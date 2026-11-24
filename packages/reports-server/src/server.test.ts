import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createReportsServer } from './server.js';

let dir: string;
let client: Client;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'reports-test-'));
  const server = createReportsServer({ outputDir: dir });
  const [a, b] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: 'test', version: '1.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
});
afterEach(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

const call = async (name: string, args: Record<string, unknown> = {}) =>
  (await client.callTool({ name, arguments: args })) as {
    isError?: boolean;
    content: { type: string; text: string }[];
    structuredContent?: { files: string[] };
  };

const sample = {
  title: 'Weekly Status',
  summary: 'All **good**.',
  filename: 'weekly',
  sections: [
    {
      heading: 'Repos',
      body: 'Intro with `code`.\n\n- one\n- two\n\n1. first\n2. second',
      table: { columns: ['Repo', 'Stars'], rows: [['a/b', 10], ['c/d', 5]] },
    },
  ],
  sources: ['GitHub: a/b'],
};

describe('reports server', () => {
  it('lists tools with annotations', async () => {
    const { tools } = await client.listTools();
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(Object.keys(by).sort()).toEqual([
      'append_section',
      'create_report',
      'delete_report',
      'list_reports',
      'ping',
      'read_report',
    ]);
    expect(by.delete_report!.annotations?.destructiveHint).toBe(true);
    expect(by.create_report!.annotations?.readOnlyHint).toBe(false);
    expect(by.create_report!.annotations?.destructiveHint).toBe(false);
    expect(by.list_reports!.annotations?.readOnlyHint).toBe(true);
    expect(by.read_report!.annotations?.readOnlyHint).toBe(true);
    expect(by.create_report!.title).toBeTruthy();
    expect(by.create_report!.outputSchema).toBeTruthy();
  });

  it('creates md + docx', async () => {
    const r = await call('create_report', sample);
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.files).toHaveLength(2);
    const md = await readFile(path.join(dir, 'weekly.md'), 'utf8');
    expect(md).toContain('# Weekly Status');
    expect(md).toContain('Generated:');
    expect(md).toContain('| Repo | Stars |');
    expect(md).toContain('| a/b | 10 |');
    expect(md).toContain('## Sources');
    expect(md).toContain('- GitHub: a/b');
    const docx = await readFile(path.join(dir, 'weekly.docx'));
    expect(docx.subarray(0, 2).toString()).toBe('PK');
    expect(docx.length).toBeGreaterThan(1000);
  });

  it('respects format md only', async () => {
    await call('create_report', { ...sample, format: 'md' });
    await expect(stat(path.join(dir, 'weekly.docx'))).rejects.toThrow();
  });

  it('refuses overwrite unless allowed', async () => {
    await call('create_report', sample);
    const r = await call('create_report', sample);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('overwrite=true');
    const ok = await call('create_report', { ...sample, overwrite: true });
    expect(ok.isError).toBeFalsy();
  });

  it('rejects path traversal and bad names', async () => {
    for (const bad of ['../evil', '..\\evil', 'a/b', 'C:\\x', 'CON', 'a'.repeat(101), 'bad*name']) {
      const r = await call('create_report', { ...sample, filename: bad });
      expect(r.isError, bad).toBe(true);
    }
    for (const tool of ['read_report', 'delete_report']) {
      const r = await call(tool, { filename: '../secret.md' });
      expect(r.isError).toBe(true);
    }
  });

  it('lists, reads, appends, deletes', async () => {
    expect((await call('list_reports')).content[0]!.text).toContain('No reports');
    await call('create_report', sample);
    const list = await call('list_reports');
    expect(list.content[0]!.text).toContain('weekly.md');
    expect(list.content[0]!.text).toContain('weekly.docx');
    const read = await call('read_report', { filename: 'weekly.md' });
    expect(read.content[0]!.text).toContain('# Weekly Status');
    const ap = await call('append_section', {
      filename: 'weekly.md',
      heading: 'Extra',
      body: '- x',
      table: { columns: ['A'], rows: [[1]] },
    });
    expect(ap.isError).toBeFalsy();
    const after = (await call('read_report', { filename: 'weekly.md' })).content[0]!.text;
    expect(after).toContain('## Extra');
    expect(after).toContain('| A |');
    expect((await call('append_section', { filename: 'weekly.docx', heading: 'x' })).isError).toBe(true);
    expect((await call('append_section', { filename: 'nope.md', heading: 'x' })).isError).toBe(true);
    const del = await call('delete_report', { filename: 'weekly.md' });
    expect(del.isError).toBeFalsy();
    await expect(stat(path.join(dir, 'weekly.md'))).rejects.toThrow();
    expect((await call('delete_report', { filename: 'weekly.md' })).isError).toBe(true);
  });

  it('read of docx returns error', async () => {
    await call('create_report', sample);
    const r = await call('read_report', { filename: 'weekly.docx' });
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('weekly.md');
  });
});
