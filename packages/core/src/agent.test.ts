import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { ActionLog } from './actionLog.js';
import { AgentRunner, type QueryFn } from './agent.js';
import type { CoreEvent } from './events.js';
import type { ServerManager } from './servers.js';
import type { ServerStatus, ToolInfo } from './types.js';

const tools: ToolInfo[] = [
  { name: 'read_file', readOnly: true, destructive: false, readOnlySource: 'annotation' },
  { name: 'write_file', readOnly: false, destructive: true, readOnlySource: 'annotation' },
];

function fakeServers(): ServerManager {
  const status: ServerStatus = {
    id: 'fs', name: 'FS', transport: 'stdio', enabled: true, approval: 'writes', status: 'connected', tools,
  };
  return {
    get: (id: string) => (id === 'fs' ? status : undefined),
    list: () => [status],
    findTool: (_s: string, t: string) => tools.find((x) => x.name === t),
    resolvedEnabled: () => ({ resolved: [{ id: 'fs', transport: 'stdio', command: 'node', args: [] }], errors: [] }),
  } as unknown as ServerManager;
}

/** Simulates the Agent SDK: assistant tool_use -> canUseTool -> tool_result -> final text -> result. */
function fakeQuery(calls: { tool: string; output: string; isError?: boolean }[], capture: { options?: Options }): QueryFn {
  return async function* ({ options }) {
    capture.options = options;
    const base = { parent_tool_use_id: null, uuid: 'u', session_id: 'sess-1' };
    yield { type: 'system', subtype: 'init', ...base } as unknown as SDKMessage;
    for (const [i, c] of calls.entries()) {
      const id = `toolu_${i}`;
      const name = `mcp__fs__${c.tool}`;
      yield { type: 'assistant', ...base, message: { content: [{ type: 'tool_use', id, name, input: { path: 'a' } }] } } as unknown as SDKMessage;
      const perm = await options!.canUseTool!(name, { path: 'a' }, { signal: options!.abortController!.signal, toolUseID: id } as never);
      const denied = perm.behavior === 'deny';
      yield {
        type: 'user', ...base,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: denied ? perm.message : c.output, is_error: denied || c.isError }] },
      } as unknown as SDKMessage;
    }
    yield { type: 'assistant', ...base, message: { content: [{ type: 'text', text: 'Done.' }] } } as unknown as SDKMessage;
    yield { type: 'result', subtype: 'success', is_error: false, result: 'Done.', total_cost_usd: 0.01, ...base } as unknown as SDKMessage;
  };
}

function setup(query: QueryFn) {
  const events: CoreEvent[] = [];
  const actions = new ActionLog();
  const runner = new AgentRunner({ rootDir: '.', servers: fakeServers(), actions, emit: (e) => events.push(e), query });
  return { events, actions, runner };
}

const types = (events: CoreEvent[]) => events.map((e) => (e.type === 'state' ? `state:${e.state}` : e.type));

describe('AgentRunner', () => {
  it('auto-runs read-only tools and reports results', async () => {
    const cap: { options?: Options } = {};
    const { events, actions, runner } = setup(fakeQuery([{ tool: 'read_file', output: 'hello' }], cap));
    await runner.run('read a');

    expect(cap.options).toMatchObject({ tools: [], strictMcpConfig: true, settingSources: [], cwd: '.' });
    expect(Object.keys(cap.options!.mcpServers!)).toEqual(['fs']);
    expect(actions.list()).toMatchObject([{ server: 'fs', tool: 'read_file', status: 'succeeded', approval: 'auto', resultPreview: 'hello' }]);
    expect(events.find((e) => e.type === 'approval_required')).toBeUndefined();
    expect(events.at(-1)).toEqual({ type: 'state', state: 'idle', detail: undefined });
    expect(events.find((e) => e.type === 'run_finished')).toMatchObject({ ok: true, costUsd: 0.01 });
  });

  it('asks before write tools and runs them after approval', async () => {
    const { events, actions, runner } = setup(fakeQuery([{ tool: 'write_file', output: 'ok' }], {}));
    const done = runner.run('write a');
    await new Promise((r) => setTimeout(r, 0));
    const req = events.find((e) => e.type === 'approval_required');
    expect(req).toMatchObject({ server: 'fs', tool: 'write_file' });
    expect(runner.currentState).toBe('awaiting_approval');
    expect(runner.approve(req!.type === 'approval_required' ? req.id : '')).toBe(true);
    await done;
    expect(actions.list()[0]).toMatchObject({ status: 'succeeded', approval: 'user' });
  });

  it('records denials and does not overwrite them with the tool_result', async () => {
    const { events, actions, runner } = setup(fakeQuery([{ tool: 'write_file', output: 'ok' }], {}));
    const done = runner.run('write a');
    await new Promise((r) => setTimeout(r, 0));
    const req = events.find((e) => e.type === 'approval_required')!;
    runner.deny((req as { id: string }).id);
    await done;
    expect(actions.list()[0]).toMatchObject({ status: 'denied', error: 'Denied by user' });
    expect(events.find((e) => e.type === 'tool_call_finished')).toMatchObject({ ok: false, error: 'Denied by user' });
  });

  it('remembers "allow for this session"', async () => {
    const { events, runner } = setup(fakeQuery([{ tool: 'write_file', output: 'ok' }, { tool: 'write_file', output: 'ok' }], {}));
    const done = runner.run('write twice');
    await new Promise((r) => setTimeout(r, 0));
    runner.approve((events.find((e) => e.type === 'approval_required') as { id: string }).id, true);
    await done;
    expect(events.filter((e) => e.type === 'approval_required')).toHaveLength(1);
  });

  it('marks failing tools as failed', async () => {
    const { actions, runner } = setup(fakeQuery([{ tool: 'read_file', output: 'ENOENT: no such file', isError: true }], {}));
    await runner.run('read missing');
    expect(actions.list()[0]).toMatchObject({ status: 'failed', error: 'ENOENT: no such file' });
  });

  it('cancels while waiting for approval', async () => {
    const { events, actions, runner } = setup(fakeQuery([{ tool: 'write_file', output: 'ok' }], {}));
    const done = runner.run('write a');
    await new Promise((r) => setTimeout(r, 0));
    runner.cancel();
    await done;
    expect(actions.list()[0]!.status).toBe('cancelled');
    expect(events.find((e) => e.type === 'run_finished')).toMatchObject({ cancelled: true, ok: false });
    expect(runner.running).toBe(false);
  });

  it('rejects a second run while busy and resumes the session afterwards', async () => {
    const cap: { options?: Options } = {};
    const { events, runner } = setup(fakeQuery([{ tool: 'write_file', output: 'ok' }], cap));
    const done = runner.run('one');
    await new Promise((r) => setTimeout(r, 0));
    await expect(runner.run('two')).rejects.toThrow(/already working/);
    runner.approve((events.find((e) => e.type === 'approval_required') as { id: string }).id);
    await done;
    const followUp = runner.run('follow-up');
    await new Promise((r) => setTimeout(r, 0));
    runner.approve((events.filter((e) => e.type === 'approval_required').at(-1) as { id: string }).id);
    await followUp;
    expect(cap.options!.resume).toBe('sess-1');
  });

  it('turns SDK failures into a readable error state', async () => {
    const failing: QueryFn = async function* () {
      throw new Error('Invalid API key · Please run /login');
    };
    const { events, runner } = setup(failing);
    await runner.run('hi');
    expect(types(events)).toContain('state:error');
    expect(events.find((e) => e.type === 'run_finished')).toMatchObject({ ok: false, error: expect.stringMatching(/not logged in/) });
  });
});
