import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { query as sdkQuery, type EffortLevel } from '@anthropic-ai/claude-agent-sdk';
import { ActionLog, previewResult } from './actionLog.js';
import { AgentRunner, type AgentRunnerOptions, type QueryFn } from './agent.js';
import { loadRegistry, parseServerConfig, readRegistryComment, saveRegistry } from './config.js';
import type { CoreEvent, CoreEventListener } from './events.js';
import { ServerManager } from './servers.js';
import type { ActionRecord, ApprovalPolicy, ServerConfig, ServerStatus } from './types.js';
import { buildVariables, type BuildVariablesOptions, type Variables } from './variables.js';

export const EFFORT_LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];

export interface HubOptions {
  /** project root: servers.json, .env and relative paths resolve against it */
  rootDir: string;
  /** default: <rootDir>/config/servers.json */
  registryPath?: string;
  /** default: <rootDir>/data/actions.jsonl; `false` disables persistence */
  actionLogPath?: string | false;
  model?: string;
  query?: QueryFn;
  sdkOptions?: AgentRunnerOptions['sdkOptions'];
  extraInstructions?: string;
  githubToken?: BuildVariablesOptions['githubToken'];
  env?: NodeJS.ProcessEnv;
}

/**
 * Facade over the MCP host core. One instance per app.
 * UIs subscribe with `on()` and drive it with the command methods.
 */
export class Hub {
  readonly servers: ServerManager;
  readonly actions: ActionLog;
  private agent!: AgentRunner;
  private listeners = new Set<CoreEventListener>();
  private variables: Variables = {};
  private readonly registryPath: string;

  constructor(private readonly opts: HubOptions) {
    this.registryPath = opts.registryPath ?? join(opts.rootDir, 'config', 'servers.json');
    const logPath = opts.actionLogPath === false ? undefined : opts.actionLogPath ?? join(opts.rootDir, 'data', 'actions.jsonl');
    this.actions = new ActionLog(logPath, (action) => this.emit({ type: 'action_updated', action }));
    this.servers = new ServerManager({
      rootDir: opts.rootDir,
      variables: this.variables,
      onChange: (servers) => this.emit({ type: 'servers_changed', servers }),
    });
  }

  on(listener: CoreEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: CoreEvent): void {
    for (const l of this.listeners) {
      try {
        l(event);
      } catch {
        /* a broken listener must not break the core */
      }
    }
  }

  /** Loads config, resolves variables/tokens and connects all enabled servers. */
  async init(): Promise<void> {
    this.variables = await buildVariables({ rootDir: this.opts.rootDir, env: this.opts.env, githubToken: this.opts.githubToken });
    this.servers.setVariables(this.variables);
    const sandbox = this.variables.FS_SANDBOX_DIR;
    if (sandbox) mkdirSync(sandbox, { recursive: true });
    if (this.variables.REPORTS_OUTPUT_DIR) mkdirSync(this.variables.REPORTS_OUTPUT_DIR, { recursive: true });
    this.agent = new AgentRunner({
      rootDir: this.opts.rootDir,
      workDir: sandbox,
      servers: this.servers,
      actions: this.actions,
      emit: (e) => this.emit(e),
      query: this.opts.query ?? (sdkQuery as unknown as QueryFn),
      model: this.opts.model ?? (this.variables.CLAUDE_MODEL || undefined),
      sdkOptions: this.opts.sdkOptions,
      extraInstructions: this.opts.extraInstructions,
    });
    this.emit({ type: 'state', state: 'idle' });
    // agent exists even if the registry is invalid, so the UI can still show the error and recover
    this.servers.load(loadRegistry(this.registryPath));
    await this.servers.connectAll();
  }

  async shutdown(): Promise<void> {
    this.agent?.cancel();
    await this.servers.closeAll();
  }

  // ---- assistant -------------------------------------------------------------

  /** Sends a request to the assistant. Resolves when the run ends (events stream meanwhile). */
  send(prompt: string): Promise<void> {
    return this.agent.run(prompt);
  }

  cancel(): void {
    this.agent.cancel();
  }

  approve(actionId: string, remember = false, input?: Record<string, unknown>): boolean {
    return this.agent.approve(actionId, remember, input);
  }

  deny(actionId: string, reason?: string): boolean {
    return this.agent.deny(actionId, reason);
  }

  newConversation(): void {
    this.agent.reset();
  }

  /** Claude session id of the current conversation, to be stored with it. */
  get sessionId(): string | undefined {
    return this.agent?.session;
  }

  /** Continue a stored conversation. Throws while a run is in progress. */
  resumeSession(sessionId: string | undefined): void {
    this.agent.resume(sessionId);
  }

  get busy(): boolean {
    return this.agent?.running ?? false;
  }

  /** Model used for the next message; undefined = the Claude Code default. */
  get model(): string | undefined {
    return this.agent?.model;
  }

  /** Switch model. Applies from the next message; the conversation continues (session resume). */
  setModel(model: string | undefined): void {
    if (model !== undefined && !/^[\w.:-]{1,80}$/.test(model)) throw new Error(`Invalid model name: ${model}`);
    this.agent.model = model || undefined;
  }

  /** Reasoning effort for the next message; undefined = the model's default. */
  get effort(): EffortLevel | undefined {
    return this.agent?.effort;
  }

  setEffort(effort: string | undefined): void {
    if (effort !== undefined && effort !== '' && !EFFORT_LEVELS.includes(effort as EffortLevel)) {
      throw new Error(`Invalid effort level: ${effort}`);
    }
    this.agent.effort = (effort || undefined) as EffortLevel | undefined;
  }

  get yolo(): boolean {
    return this.agent?.yolo ?? false;
  }

  /**
   * YOLO mode: calls that would wait for the user run at once. Switching it on also allows
   * everything that is waiting right now. The action log marks these calls `yolo`.
   */
  setYolo(on: boolean): void {
    this.agent.yolo = !!on;
    if (on) this.agent.approveAllPending();
  }

  get state() {
    return this.agent?.currentState ?? 'idle';
  }

  // ---- servers -----------------------------------------------------------------

  /** Absolute folders used by the app (sandbox = filesystem server root, reports = report output). */
  get paths(): { root: string; sandbox: string; reports: string; registry: string } {
    return {
      root: this.opts.rootDir,
      sandbox: this.variables.FS_SANDBOX_DIR ?? '',
      reports: this.variables.REPORTS_OUTPUT_DIR ?? '',
      registry: this.registryPath,
    };
  }

  getServerConfig(id: string): ServerConfig {
    return this.requireConfig(id);
  }

  listServers(): ServerStatus[] {
    return this.servers.list();
  }

  listActions(): ActionRecord[] {
    return this.actions.list();
  }

  /** Validates, saves and connects a new server. */
  async addServer(input: unknown): Promise<ServerStatus> {
    const cfg = parseServerConfig(input);
    if (this.servers.getConfig(cfg.id)) throw new Error(`A server with id "${cfg.id}" already exists.`);
    this.servers.setConfig(cfg);
    this.persist();
    return this.servers.connect(cfg.id);
  }

  async updateServer(id: string, input: unknown): Promise<ServerStatus> {
    if (!this.servers.getConfig(id)) throw new Error(`Unknown server "${id}"`);
    const cfg = parseServerConfig({ ...(input as object), id });
    this.servers.setConfig(cfg);
    this.persist();
    return this.servers.connect(id);
  }

  async removeServer(id: string): Promise<void> {
    await this.servers.remove(id);
    this.persist();
  }

  async setServerEnabled(id: string, enabled: boolean): Promise<ServerStatus> {
    const cfg = this.requireConfig(id);
    this.servers.setConfig({ ...cfg, enabled });
    this.persist();
    if (enabled) return this.servers.connect(id);
    await this.servers.disconnect(id);
    return this.servers.get(id)!;
  }

  setApprovalPolicy(id: string, approval: ApprovalPolicy): ServerStatus {
    const cfg = this.requireConfig(id);
    this.servers.setConfig({ ...cfg, approval });
    this.persist();
    // setConfig does not emit; reconnect not needed for a policy change
    this.emit({ type: 'servers_changed', servers: this.servers.list() });
    return this.servers.get(id)!;
  }

  reconnect(id: string): Promise<ServerStatus> {
    return this.servers.connect(id);
  }

  /**
   * Runs one tool directly (manual "try it" from the tools panel). Logged like agent actions.
   * Manual calls are explicit user actions, so no extra approval step.
   */
  async callTool(serverId: string, tool: string, args: Record<string, unknown>): Promise<ActionRecord> {
    const id = `manual-${randomUUID()}`;
    const startedAt = Date.now();
    this.actions.upsert({ id, source: 'manual', server: serverId, tool, args, status: 'running', approval: 'user', startedAt });
    this.emit({ type: 'tool_call_started', id, server: serverId, tool, args, startedAt });
    try {
      const { ok, result } = await this.servers.callTool(serverId, tool, args);
      const preview = previewResult(result);
      const finishedAt = Date.now();
      this.emit({ type: 'tool_call_finished', id, ok, result: ok ? preview : undefined, error: ok ? undefined : preview, finishedAt });
      return this.actions.update(id, { status: ok ? 'succeeded' : 'failed', finishedAt, resultPreview: preview, error: ok ? undefined : preview })!;
    } catch (e) {
      const error = (e as Error).message;
      const finishedAt = Date.now();
      this.emit({ type: 'tool_call_finished', id, ok: false, error, finishedAt });
      return this.actions.update(id, { status: 'failed', finishedAt, error })!;
    }
  }

  private requireConfig(id: string): ServerConfig {
    const cfg = this.servers.getConfig(id);
    if (!cfg) throw new Error(`Unknown server "${id}"`);
    return cfg;
  }

  private persist(): void {
    saveRegistry(this.registryPath, this.servers.getConfigs(), readRegistryComment(this.registryPath));
  }
}
