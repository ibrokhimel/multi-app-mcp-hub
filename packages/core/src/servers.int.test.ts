/**
 * Integration tests against real MCP servers over stdio (no network):
 * our reports server (built dist) and the official filesystem server.
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseServerConfig } from './config.js';
import { ServerManager } from './servers.js';

const root = join(import.meta.dirname, '../../..');
const require = createRequire(import.meta.url);
const fsServerEntry = join(dirname(require.resolve('@modelcontextprotocol/server-filesystem/package.json')), 'dist', 'index.js');

const manager = new ServerManager({ rootDir: root, variables: { FS_SANDBOX_DIR: join(root, 'demo', 'sandbox') } });
manager.load([
  parseServerConfig({ id: 'reports', name: 'Reports', transport: 'stdio', command: 'node', args: ['packages/reports-server/dist/index.js'] }),
  parseServerConfig({ id: 'filesystem', name: 'FS', transport: 'stdio', command: 'node', args: [fsServerEntry, '${FS_SANDBOX_DIR}'] }),
  parseServerConfig({ id: 'broken', name: 'Broken', transport: 'stdio', command: 'definitely-not-a-command-xyz' }),
  parseServerConfig({ id: 'off', name: 'Off', transport: 'stdio', command: 'node', enabled: false }),
]);

afterAll(() => manager.closeAll());

describe('ServerManager (real servers)', () => {
  it('connects enabled servers and discovers tools', async () => {
    await manager.connectAll();
    const reports = manager.get('reports')!;
    expect(reports.status).toBe('connected');
    expect(reports.serverInfo?.name).toBe('reports');
    expect(reports.tools.map((t) => t.name)).toContain('ping');

    const fs = manager.get('filesystem')!;
    expect(fs.status).toBe('connected');
    expect(fs.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['read_text_file', 'write_file', 'list_directory']));
    expect(fs.tools.find((t) => t.name === 'read_text_file')!.readOnly).toBe(true);
    expect(fs.tools.find((t) => t.name === 'write_file')!.readOnly).toBe(false);

    expect(manager.get('off')!.status).toBe('disabled');
  }, 60_000);

  it('shows an actionable error for a missing command', () => {
    const broken = manager.get('broken')!;
    expect(broken.status).toBe('error');
    expect(broken.error).toMatch(/Command not found|not recognized|ENOENT|exited/i);
  });

  it('executes tools directly', async () => {
    expect(await manager.callTool('reports', 'ping', {})).toMatchObject({ ok: true, result: { content: [{ text: 'pong' }] } });
    const res = await manager.callTool('filesystem', 'read_text_file', { path: join(root, 'demo', 'sandbox', 'README.md') });
    expect(res.ok).toBe(true);
    const outside = await manager.callTool('filesystem', 'read_text_file', { path: join(root, 'package.json') });
    expect(outside.ok).toBe(false);
  });

  it('refuses calls to servers that are not connected', async () => {
    await expect(manager.callTool('off', 'x', {})).rejects.toThrow(/not connected/);
  });
});
