import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ActionLog, previewResult } from './actionLog.js';
import { classifyTool, decideApproval, parseMcpToolName } from './policy.js';
import type { ToolInfo } from './types.js';

const tool = (readOnly: boolean, destructive = !readOnly): ToolInfo => ({
  name: 't',
  readOnly,
  destructive,
  readOnlySource: 'annotation',
});

describe('approval policy', () => {
  it.each([
    ['writes', tool(true), false, 'auto'],
    ['writes', tool(false), false, 'ask'],
    ['writes', undefined, false, 'ask'],
    ['always', tool(true), false, 'ask'],
    ['never', tool(false), false, 'auto'],
    ['always', tool(false), true, 'auto'],
  ] as const)('%s / tool=%o / sessionAllowed=%s -> %s', (policy, t, allowed, expected) => {
    expect(decideApproval(policy, t, allowed).decision).toBe(expected);
  });

  it('explains why approval is needed', () => {
    expect(decideApproval('writes', tool(false, true), false).reason).toMatch(/modify or delete/);
  });
});

describe('tool classification', () => {
  it('trusts annotations over the name', () => {
    expect(classifyTool('get_thing', { readOnlyHint: false })).toMatchObject({ readOnly: false, readOnlySource: 'annotation' });
    expect(classifyTool('write_file', { readOnlyHint: false, destructiveHint: false }).destructive).toBe(false);
  });
  it('falls back to a name heuristic', () => {
    expect(classifyTool('list_issues')).toMatchObject({ readOnly: true, readOnlySource: 'heuristic' });
    expect(classifyTool('create_issue')).toMatchObject({ readOnly: false, destructive: true });
  });
});

describe('parseMcpToolName', () => {
  it('splits server and tool at the first "__"', () => {
    expect(parseMcpToolName('mcp__github__list_issues')).toEqual({ server: 'github', tool: 'list_issues' });
    expect(parseMcpToolName('mcp__my_server__a__b')).toEqual({ server: 'my_server', tool: 'a__b' });
    expect(parseMcpToolName('mcp__my-fs__read_file')).toEqual({ server: 'my-fs', tool: 'read_file' });
    expect(parseMcpToolName('Bash')).toBeUndefined();
  });
});

describe('ActionLog', () => {
  it('previews MCP content and truncates long text', () => {
    expect(previewResult({ content: [{ type: 'text', text: 'hi' }, { type: 'image', mimeType: 'image/png' }] })).toBe('hi\n[image image/png]');
    expect(previewResult('x'.repeat(50), 10)).toBe(`${'x'.repeat(10)}… (40 more chars)`);
  });

  it('persists snapshots and marks unfinished actions as cancelled on reload', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'log-')), 'actions.jsonl');
    const changes: string[] = [];
    const log = new ActionLog(path, (r) => changes.push(r.status));
    log.upsert({ id: '1', source: 'agent', server: 's', tool: 't', args: {}, status: 'running', startedAt: 1 });
    log.update('1', { status: 'succeeded', finishedAt: 2 });
    log.upsert({ id: '2', source: 'agent', server: 's', tool: 't', args: {}, status: 'running', startedAt: 3 });
    expect(changes).toEqual(['running', 'succeeded', 'running']);

    const reloaded = new ActionLog(path);
    expect(reloaded.list().map((r) => [r.id, r.status])).toEqual([
      ['1', 'succeeded'],
      ['2', 'cancelled'],
    ]);
  });
});
