/**
 * Hub-level integration: add/disable/policy/remove a server through the public API,
 * persisted to a temp registry, using our real reports server over stdio. No LLM involved.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { CoreEvent } from './events.js';
import { Hub } from './hub.js';

const root = join(import.meta.dirname, '../../..');
const dir = mkdtempSync(join(tmpdir(), 'hub-'));
const registryPath = join(dir, 'servers.json');
writeFileSync(registryPath, JSON.stringify({ $comment: 'test', servers: [] }));

const events: CoreEvent[] = [];
const hub = new Hub({
  rootDir: root,
  registryPath,
  actionLogPath: false,
  env: { FS_SANDBOX_DIR: join(dir, 'sandbox'), REPORTS_OUTPUT_DIR: join(dir, 'out') },
  githubToken: async () => undefined,
  query: async function* () {},
});
hub.on((e) => events.push(e));
afterAll(() => hub.shutdown());

const reports = {
  id: 'reports',
  name: 'Reports',
  transport: 'stdio',
  command: 'node',
  args: ['${PROJECT_ROOT}/packages/reports-server/dist/index.js'],
  env: { REPORTS_OUTPUT_DIR: '${REPORTS_OUTPUT_DIR}' },
};

describe('Hub server management', () => {
  it('starts with an empty registry', async () => {
    await hub.init();
    expect(hub.listServers()).toEqual([]);
  });

  it('adds, connects and persists a new server', async () => {
    const status = await hub.addServer(reports);
    expect(status).toMatchObject({ status: 'connected', approval: 'writes' });
    expect(status.tools.map((t) => t.name)).toContain('create_report');
    const saved = JSON.parse(readFileSync(registryPath, 'utf8'));
    expect(saved.$comment).toBe('test');
    expect(saved.servers[0]).toMatchObject({ id: 'reports', args: ['${PROJECT_ROOT}/packages/reports-server/dist/index.js'] });
    expect(events.some((e) => e.type === 'servers_changed')).toBe(true);
  }, 30_000);

  it('rejects duplicates and invalid configs with readable errors', async () => {
    await expect(hub.addServer(reports)).rejects.toThrow(/already exists/);
    await expect(hub.addServer({ id: 'x', name: 'X', transport: 'http' })).rejects.toThrow(/url/);
  });

  it('runs a tool manually and logs it', async () => {
    const action = await hub.callTool('reports', 'list_reports', {});
    expect(action).toMatchObject({ source: 'manual', status: 'succeeded' });
    expect(hub.listActions().at(-1)!.id).toBe(action.id);
  });

  it('logs a failing manual call as failed', async () => {
    const action = await hub.callTool('reports', 'read_report', { filename: '../../secret.md' });
    expect(action.status).toBe('failed');
    expect(action.error).toBeTruthy();
  });

  it('changes approval policy and enabled state', async () => {
    expect(hub.setApprovalPolicy('reports', 'always').approval).toBe('always');
    expect((await hub.setServerEnabled('reports', false)).status).toBe('disabled');
    expect((await hub.setServerEnabled('reports', true)).status).toBe('connected');
    expect(JSON.parse(readFileSync(registryPath, 'utf8')).servers[0]).toMatchObject({ approval: 'always', enabled: true });
  }, 30_000);

  it('reports a missing variable as a server error instead of crashing', async () => {
    const status = await hub.addServer({ id: 'needs-token', name: 'Needs token', transport: 'http', url: 'https://example.invalid/mcp', headers: { Authorization: 'Bearer ${SOME_MISSING_TOKEN}' } });
    expect(status.status).toBe('error');
    expect(status.error).toMatch(/SOME_MISSING_TOKEN/);
  });

  it('removes servers', async () => {
    await hub.removeServer('needs-token');
    await hub.removeServer('reports');
    expect(hub.listServers()).toEqual([]);
    expect(JSON.parse(readFileSync(registryPath, 'utf8')).servers).toEqual([]);
  });
});
