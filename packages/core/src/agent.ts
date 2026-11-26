import { randomUUID } from 'node:crypto';
import type {
  CanUseTool,
  EffortLevel,
  McpServerConfig,
  Options,
  PermissionResult,
  SDKMessage,
} from '@anthropic-ai/claude-agent-sdk';
import { previewResult, type ActionLog } from './actionLog.js';
import type { ResolvedServer } from './config.js';
import type { AssistantState, CoreEvent } from './events.js';
import { decideApproval, parseMcpToolName } from './policy.js';
import type { ServerManager } from './servers.js';

/** Signature of the Agent SDK `query` function; injectable so tests can run without the CLI. */
export type QueryFn = (params: { prompt: string; options?: Options }) => AsyncIterable<SDKMessage>;

export interface AgentRunnerOptions {
  rootDir: string;
  /**
   * Working directory for Claude. Claude Code advertises it to MCP servers as the client "root",
   * and roots-aware servers (e.g. the filesystem server) replace their allowed directories with it.
   * Keep it pointed at the sandbox so the agent cannot widen file access. Default: rootDir.
   */
  workDir?: string;
  servers: ServerManager;
  actions: ActionLog;
  emit: (event: CoreEvent) => void;
  query: QueryFn;
  model?: string;
  maxTurns?: number;
  /** extra/override Agent SDK options (e.g. pathToClaudeCodeExecutable inside Electron) */
  sdkOptions?: Partial<Options>;
  /** extra instructions appended to the system prompt */
  extraInstructions?: string;
}

interface Decision {
  approved: boolean;
  remember?: boolean;
  /** edited tool input (approve only) */
  input?: Record<string, unknown>;
  /** reason told to Claude (deny only) */
  reason?: string;
}

interface PendingApproval {
  resolve: (d: Decision) => void;
}

/** Limit on a denial reason, so the user can't paste a novel into the tool result. */
const MAX_REASON = 500;

export class RunInProgressError extends Error {
  constructor() {
    super('The assistant is already working. Wait for it to finish or cancel it first.');
    this.name = 'RunInProgressError';
  }
}

function toSdkServer(s: ResolvedServer): McpServerConfig {
  if (s.transport === 'stdio') {
    return { type: 'stdio', command: s.command, args: s.args, env: s.env, alwaysLoad: true };
  }
  return { type: 'http', url: s.url, headers: s.headers, alwaysLoad: true };
}

/**
 * Runs one user request through Claude (via the Agent SDK and the user's Claude Code login),
 * with only MCP tools available. Every tool call passes through `canUseTool`, where the
 * server's approval policy decides whether to run it automatically or ask the user.
 */
export class AgentRunner {
  private abort?: AbortController;
  private runId?: string;
  private sessionId?: string;
  private pending = new Map<string, PendingApproval>();
  /** "server/tool" pairs the user allowed for the rest of this conversation */
  private sessionAllowed = new Set<string>();
  private state: AssistantState = 'idle';
  /** Model for the next run; undefined = the Claude Code default. Can change between runs. */
  model: string | undefined;
  /** Reasoning effort for the next run; undefined = the model's default. */
  effort: EffortLevel | undefined;
  /**
   * YOLO mode: every call that would wait for the user runs at once and is logged as `yolo`.
   * Disabled applications and unknown tools are still refused, and the log still records everything.
   */
  yolo = false;

  constructor(private readonly opts: AgentRunnerOptions) {
    this.model = opts.model;
  }

  get running(): boolean {
    return this.abort !== undefined;
  }

  get currentState(): AssistantState {
    return this.state;
  }

  /** Id of the Claude session behind the current conversation (undefined before the first message). */
  get session(): string | undefined {
    return this.sessionId;
  }

  /**
   * Continues an earlier conversation (or starts a fresh one with `undefined`).
   * "Allow for this conversation" approvals belong to a conversation, so they are cleared.
   */
  resume(sessionId: string | undefined): void {
    if (this.running) throw new RunInProgressError();
    this.sessionId = sessionId;
    this.sessionAllowed.clear();
  }

  /** Starts a fresh conversation (forgets context and session approvals). */
  reset(): void {
    if (this.running) throw new RunInProgressError();
    this.sessionId = undefined;
    this.sessionAllowed.clear();
  }

  async run(prompt: string): Promise<void> {
    if (this.running) throw new RunInProgressError();
    const text = prompt.trim();
    if (!text) return;

    const runId = randomUUID();
    const abort = new AbortController();
    this.abort = abort;
    this.runId = runId;
    const started = Date.now();
    let costUsd: number | undefined;
    let error: string | undefined;
    let streamed = '';
    let reasoning = '';
    let reasoningBlock = 0;

    this.opts.emit({ type: 'message', role: 'user', text, partial: false });
    this.setState('thinking');

    const { resolved, errors } = this.opts.servers.resolvedEnabled();
    const mcpServers = Object.fromEntries(resolved.map((s) => [s.id, toSdkServer(s)]));

    try {
      if (!resolved.length) throw new Error('No applications are connected. Enable at least one server first.');
      const iterator = this.opts.query({
        prompt: text,
        options: {
          cwd: this.opts.workDir ?? this.opts.rootDir,
          mcpServers,
          strictMcpConfig: true,
          tools: [],
          settingSources: [],
          permissionMode: 'default',
          canUseTool: this.canUseTool,
          includePartialMessages: true,
          abortController: abort,
          maxTurns: this.opts.maxTurns ?? 30,
          resume: this.sessionId,
          systemPrompt: this.systemPrompt(errors),
          ...(this.model ? { model: this.model } : {}),
          ...(this.effort ? { effort: this.effort } : {}),
          // ask for the reasoning summary; a model that does not think for a request just sends none
          thinking: { type: 'adaptive', display: 'summarized' },
          ...this.opts.sdkOptions,
        },
      });

      for await (const msg of iterator) {
        if (abort.signal.aborted) break;
        switch (msg.type) {
          case 'system':
            if (msg.subtype === 'init') this.sessionId = msg.session_id;
            break;
          case 'stream_event': {
            const ev = msg.event;
            if (msg.parent_tool_use_id) break;
            if (ev.type === 'message_start') streamed = '';
            if (ev.type === 'content_block_start' && ev.content_block.type === 'thinking') {
              reasoning = '';
              reasoningBlock++;
            }
            if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta') {
              reasoning += ev.delta.thinking;
              this.opts.emit({ type: 'thinking', text: reasoning, block: reasoningBlock, partial: true });
              if (this.state !== 'awaiting_approval') this.setState('thinking');
            }
            if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
              streamed += ev.delta.text;
              this.opts.emit({ type: 'message', role: 'assistant', text: streamed, partial: true });
              if (this.state !== 'awaiting_approval') this.setState('thinking');
            }
            break;
          }
          case 'assistant':
            if (msg.parent_tool_use_id) break;
            // reasoning that was not streamed (no deltas) arrives whole in the final message
            if (!reasoning) {
              for (const b of msg.message.content as { type?: string; thinking?: string }[]) {
                if (b.type === 'thinking' && b.thinking) {
                  reasoningBlock++;
                  this.opts.emit({ type: 'thinking', text: b.thinking, block: reasoningBlock, partial: false });
                }
              }
            }
            this.onAssistant(msg.message.content as unknown[]);
            streamed = '';
            reasoning = '';
            break;
          case 'user':
            this.onToolResults(msg.message.content as unknown);
            break;
          case 'result':
            this.sessionId = msg.session_id;
            costUsd = msg.total_cost_usd;
            if (msg.subtype !== 'success') {
              error = msg.subtype === 'error_max_turns'
                ? 'Stopped: the task needed too many steps. Try breaking it into smaller requests.'
                : `The assistant stopped with an error (${msg.subtype}).`;
            } else if (msg.is_error) {
              error = typeof msg.result === 'string' && msg.result ? msg.result : 'The assistant reported an error.';
            }
            break;
        }
      }
    } catch (e) {
      if (!abort.signal.aborted) error = explainAgentError(e);
    } finally {
      const cancelled = abort.signal.aborted;
      this.finishOpenActions(runId, cancelled ? 'cancelled' : 'failed', cancelled ? 'Cancelled by user' : error ?? 'Run ended');
      for (const p of this.pending.values()) p.resolve({ approved: false });
      this.pending.clear();
      this.abort = undefined;
      this.runId = undefined;
      this.opts.emit({
        type: 'run_finished',
        runId,
        ok: !error && !cancelled,
        cancelled,
        error,
        durationMs: Date.now() - started,
        costUsd,
      });
      if (error && !cancelled) this.setState('error', error);
      else this.setState('idle');
    }
  }

  /** Stops the current run. Pending approvals are denied, running actions marked cancelled. */
  cancel(): void {
    if (!this.abort) return;
    this.abort.abort();
    for (const p of this.pending.values()) p.resolve({ approved: false });
    this.pending.clear();
  }

  /** Allows every call that is waiting for the user (used when YOLO mode is switched on mid-run). */
  approveAllPending(): number {
    const waiting = [...this.pending.values()];
    for (const p of waiting) p.resolve({ approved: true });
    return waiting.length;
  }

  /**
   * Allows a waiting call. `input` replaces the arguments Claude proposed (the user edited them);
   * it must be a plain JSON object.
   */
  approve(actionId: string, remember = false, input?: Record<string, unknown>): boolean {
    const p = this.pending.get(actionId);
    if (!p) return false;
    if (input !== undefined && (input === null || typeof input !== 'object' || Array.isArray(input))) {
      throw new Error('Edited arguments must be a JSON object.');
    }
    p.resolve({ approved: true, remember, input });
    return true;
  }

  /** Denies a waiting call. A non-empty `reason` is passed to Claude so it can change course. */
  deny(actionId: string, reason?: string): boolean {
    const p = this.pending.get(actionId);
    if (!p) return false;
    const r = reason?.trim().slice(0, MAX_REASON);
    p.resolve({ approved: false, reason: r || undefined });
    return true;
  }

  private readonly canUseTool: CanUseTool = async (toolName, input, options): Promise<PermissionResult> => {
    const id = options.toolUseID;
    const parsed = parseMcpToolName(toolName);
    if (!parsed) {
      return { behavior: 'deny', message: `Tool ${toolName} is not available in MCP Hub.` };
    }
    const server = this.opts.servers.get(parsed.server);
    if (!server || !server.enabled) {
      return { behavior: 'deny', message: `Application "${parsed.server}" is disabled by the user.` };
    }
    const tool = this.opts.servers.findTool(parsed.server, parsed.tool);
    const key = `${parsed.server}/${parsed.tool}`;
    const { decision, reason } = decideApproval(server.approval, tool, this.sessionAllowed.has(key));

    this.ensureAction(id, parsed.server, parsed.tool, input);

    if (decision === 'auto') {
      this.opts.actions.update(id, { status: 'running', approval: 'auto' });
      return { behavior: 'allow', updatedInput: input };
    }

    if (this.yolo) {
      this.opts.actions.update(id, { status: 'running', approval: 'yolo' });
      return { behavior: 'allow', updatedInput: input };
    }

    this.opts.actions.update(id, { status: 'pending_approval' });
    this.opts.emit({ type: 'approval_required', id, server: parsed.server, tool: parsed.tool, args: input, reason });
    this.setState('awaiting_approval');

    const d = await new Promise<Decision>((resolve) => {
      const onAbort = () => resolve({ approved: false });
      options.signal.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, {
        resolve: (dec) => {
          options.signal.removeEventListener('abort', onAbort);
          this.pending.delete(id);
          if (dec.approved && dec.remember) this.sessionAllowed.add(key);
          resolve(dec);
        },
      });
    });

    this.opts.emit({ type: 'approval_resolved', id, approved: d.approved });
    if (d.approved) {
      const edited = d.input !== undefined && JSON.stringify(d.input) !== JSON.stringify(input);
      this.opts.actions.update(id, {
        status: 'running',
        approval: 'user',
        ...(edited ? { edited: true, originalArgs: input, args: d.input } : {}),
      });
      this.setState('acting');
      return { behavior: 'allow', updatedInput: edited ? d.input! : input };
    }
    const error = d.reason ? `Denied by user: ${d.reason}` : 'Denied by user';
    this.opts.actions.update(id, {
      status: this.abort?.signal.aborted ? 'cancelled' : 'denied',
      approval: 'denied',
      finishedAt: Date.now(),
      error,
      ...(d.reason ? { denyReason: d.reason } : {}),
    });
    this.opts.emit({ type: 'tool_call_finished', id, ok: false, error, finishedAt: Date.now() });
    if (!this.abort?.signal.aborted) this.setState('thinking');
    return {
      behavior: 'deny',
      message: d.reason
        ? `The user denied this action and said: "${d.reason}". Do not retry it as it was; follow what the user said.`
        : 'The user denied this action. Do not retry it; continue without it or ask the user what to do.',
    };
  };

  /** Creates the action record the first time a tool_use id is seen (canUseTool or assistant message). */
  private ensureAction(id: string, server: string, tool: string, args: unknown): void {
    if (this.opts.actions.get(id)) return;
    const startedAt = Date.now();
    this.opts.actions.upsert({ id, runId: this.runId, source: 'agent', server, tool, args, status: 'running', startedAt });
    this.opts.emit({ type: 'tool_call_started', id, server, tool, args, startedAt });
  }

  private onAssistant(content: unknown[]): void {
    const texts: string[] = [];
    for (const block of content) {
      const b = block as { type?: string; text?: string; id?: string; name?: string; input?: unknown };
      if (b.type === 'text' && b.text) texts.push(b.text);
      if (b.type === 'tool_use' && b.id && b.name) {
        const parsed = parseMcpToolName(b.name);
        this.ensureAction(b.id, parsed?.server ?? 'unknown', parsed?.tool ?? b.name, b.input);
        this.setState('acting', parsed ? `${parsed.server}: ${parsed.tool}` : b.name);
      }
    }
    if (texts.length) this.opts.emit({ type: 'message', role: 'assistant', text: texts.join('\n\n'), partial: false });
  }

  private onToolResults(content: unknown): void {
    if (!Array.isArray(content)) return;
    for (const block of content) {
      const b = block as { type?: string; tool_use_id?: string; content?: unknown; is_error?: boolean };
      if (b.type !== 'tool_result' || !b.tool_use_id) continue;
      const action = this.opts.actions.get(b.tool_use_id);
      if (!action || action.status === 'denied' || action.status === 'cancelled') continue;
      const ok = !b.is_error;
      const preview = previewResult(b.content);
      const finishedAt = Date.now();
      this.opts.actions.update(b.tool_use_id, {
        status: ok ? 'succeeded' : 'failed',
        finishedAt,
        resultPreview: preview,
        error: ok ? undefined : preview,
      });
      this.opts.emit({
        type: 'tool_call_finished',
        id: b.tool_use_id,
        ok,
        result: ok ? preview : undefined,
        error: ok ? undefined : preview,
        finishedAt,
      });
    }
    if (this.state === 'acting') this.setState('thinking');
  }

  private finishOpenActions(runId: string, status: 'cancelled' | 'failed', error: string): void {
    for (const a of this.opts.actions.list()) {
      if (a.runId !== runId || (a.status !== 'running' && a.status !== 'pending_approval')) continue;
      const finishedAt = Date.now();
      this.opts.actions.update(a.id, { status, error, finishedAt });
      this.opts.emit({ type: 'tool_call_finished', id: a.id, ok: false, error, finishedAt });
    }
  }

  private stateDetail?: string;

  private setState(state: AssistantState, detail?: string): void {
    if (state === this.state && detail === this.stateDetail) return;
    this.state = state;
    this.stateDetail = detail;
    this.opts.emit({ type: 'state', state, detail });
  }

  private systemPrompt(serverErrors: { id: string; error: string }[]): string {
    const apps = this.opts.servers
      .list()
      .filter((s) => s.enabled)
      .map((s) => {
        const status = s.status === 'connected' ? `${s.tools.length} tools` : `status: ${s.status}${s.error ? ` (${s.error})` : ''}`;
        return `- ${s.id} — ${s.name}${s.description ? `: ${s.description}` : ''} [${status}]`;
      })
      .join('\n');
    const broken = serverErrors.map((e) => `- ${e.id}: ${e.error}`).join('\n');
    return [
      'You are MCP Hub, a desktop assistant that operates the user\'s connected applications through MCP tools.',
      'Tools are named mcp__<application>__<tool>. Connected applications:',
      apps || '- (none)',
      broken ? `These applications could not be started:\n${broken}` : '',
      '',
      'Rules:',
      '- Perform real actions with the tools; never invent tool results or claim an action you did not perform.',
      '- Read or look things up before changing anything. Combine applications when the request needs it.',
      '- Some actions need the user\'s approval. If an action is denied, do not retry it; continue without it or ask.',
      '- If a tool fails, read the error, explain it in one sentence and try a sensible alternative once.',
      '- The filesystem application only allows paths inside its sandbox folder; call its list_allowed_directories tool if unsure.',
      '- Finish with a short summary: what you did, in which application, and the result (with file paths or links).',
      '- Be concise. Use Markdown for structure.',
      this.opts.extraInstructions ?? '',
    ]
      .filter((l) => l !== '')
      .join('\n');
  }
}

/** Maps Agent SDK / CLI failures to actionable messages. */
export function explainAgentError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/not logged in|login|authenticat|invalid api key|401/i.test(msg)) {
    return 'Claude is not logged in. Run `claude` in a terminal and log in, then try again.';
  }
  if (/ENOENT|spawn/i.test(msg) && /claude/i.test(msg)) {
    return 'Could not start Claude Code. Make sure the `claude` CLI is installed.';
  }
  if (/rate limit|429|overloaded|529/i.test(msg)) return 'Claude is rate-limited or overloaded right now. Try again shortly.';
  return msg;
}
