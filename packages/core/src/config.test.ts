import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadRegistry, parseServerConfig, RegistryError, resolveServer, saveRegistry } from './config.js';
import { buildVariables, MissingVariablesError, parseDotEnv, substitute } from './variables.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'mcp-core-'));

describe('variables', () => {
  it('parses .env lines, comments and quotes', () => {
    expect(parseDotEnv('# c\nA=1\nB="two words"\nC=\n bad line\n')).toEqual({ A: '1', B: 'two words', C: '' });
  });

  it('substitutes and collects missing names', () => {
    const missing = new Set<string>();
    expect(substitute('Bearer ${TOKEN} ${NOPE}', { TOKEN: 'abc' }, missing)).toBe('Bearer abc ');
    expect([...missing]).toEqual(['NOPE']);
  });

  it('applies precedence defaults < .env < env, absolutises paths, uses token provider', async () => {
    const root = tmp();
    writeFileSync(join(root, '.env'), 'FS_SANDBOX_DIR=from-file\nCLAUDE_MODEL=file-model\nGITHUB_TOKEN=\n');
    const vars = await buildVariables({
      rootDir: root,
      env: { CLAUDE_MODEL: 'env-model' },
      githubToken: async () => 'gh-token',
    });
    expect(vars.CLAUDE_MODEL).toBe('env-model');
    expect(vars.FS_SANDBOX_DIR).toBe(join(root, 'from-file'));
    expect(vars.REPORTS_OUTPUT_DIR).toBe(join(root, 'demo', 'sandbox', 'output'));
    expect(vars.GITHUB_TOKEN).toBe('gh-token');
  });

  it('prefers an explicit GITHUB_TOKEN over the gh CLI', async () => {
    const vars = await buildVariables({ rootDir: tmp(), env: { GITHUB_TOKEN: 'explicit' }, githubToken: async () => 'gh' });
    expect(vars.GITHUB_TOKEN).toBe('explicit');
  });
});

describe('server config', () => {
  it('applies defaults and rejects bad ids with a readable message', () => {
    const cfg = parseServerConfig({ id: 'fs', name: 'FS', transport: 'stdio', command: 'node' });
    expect(cfg).toMatchObject({ enabled: true, approval: 'writes', args: [] });
    expect(() => parseServerConfig({ id: 'Bad Id', name: 'x', transport: 'stdio', command: 'x' })).toThrow(/id must be lowercase/);
    expect(() => parseServerConfig({ id: 'a__b', name: 'x', transport: 'stdio', command: 'x' })).toThrow(/must not contain "__"/);
    expect(() => parseServerConfig({ id: 'h', name: 'x', transport: 'http' })).toThrow(RegistryError);
  });

  it('wraps npx with cmd /c on Windows only', () => {
    const cfg = parseServerConfig({ id: 'fs', name: 'FS', transport: 'stdio', command: 'npx', args: ['-y', 'pkg', '${DIR}'] });
    expect(resolveServer(cfg, { DIR: 'C:\\s' }, 'win32')).toMatchObject({ command: 'cmd', args: ['/c', 'npx', '-y', 'pkg', 'C:\\s'] });
    expect(resolveServer(cfg, { DIR: '/s' }, 'linux')).toMatchObject({ command: 'npx', args: ['-y', 'pkg', '/s'] });
  });

  it('reports every missing variable at once', () => {
    const cfg = parseServerConfig({ id: 'gh', name: 'GH', transport: 'http', url: '${URL}', headers: { Authorization: 'Bearer ${TOKEN}' } });
    try {
      resolveServer(cfg, {});
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(MissingVariablesError);
      expect((e as MissingVariablesError).missing.sort()).toEqual(['TOKEN', 'URL']);
    }
  });

  it('round-trips the registry file and rejects duplicates', () => {
    const dir = tmp();
    const path = join(dir, 'servers.json');
    saveRegistry(path, [{ id: 'a', name: 'A', transport: 'http', url: 'https://x' }], 'note');
    expect(JSON.parse(readFileSync(path, 'utf8')).$comment).toBe('note');
    expect(loadRegistry(path)[0]).toMatchObject({ id: 'a', approval: 'writes' });

    writeFileSync(path, JSON.stringify({ servers: [{ id: 'a', name: 'A', transport: 'http', url: 'u' }, { id: 'a', name: 'B', transport: 'http', url: 'u' }] }));
    expect(() => loadRegistry(path)).toThrow(/Duplicate server id "a"/);
    writeFileSync(path, '{ not json');
    expect(() => loadRegistry(path)).toThrow(/Could not parse/);
  });

  it('loads the real project registry', () => {
    const servers = loadRegistry(join(import.meta.dirname, '../../../config/servers.json'));
    expect(servers.map((s) => s.id)).toEqual(['filesystem', 'github', 'reports', 'freecad']);
  });
});
