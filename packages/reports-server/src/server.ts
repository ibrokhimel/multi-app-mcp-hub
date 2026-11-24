import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { appendFile, mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { reportToDocx } from './docx.js';
import { ReportError, resolveReportFile, slugify, timestamp, validateName } from './files.js';
import { reportToMarkdown, sectionToMarkdown } from './markdown.js';

const tableSchema = z
  .object({
    columns: z.array(z.string()).min(1).describe('Column headers'),
    rows: z.array(z.array(z.union([z.string(), z.number()]))).describe('Rows; each row lists cell values in column order'),
  })
  .describe('Optional table, rendered as a real table');
const sectionSchema = z.object({
  heading: z.string().min(1).describe('Section heading'),
  body: z.string().optional().describe('Markdown: paragraphs, "- " bullets, "1. " numbered items, **bold**, `code`'),
  table: tableSchema.optional(),
});

const text = (t: string): CallToolResult => ({ content: [{ type: 'text', text: t }] });
const fail = (t: string): CallToolResult => ({ isError: true, content: [{ type: 'text', text: t }] });

function wrap<A>(fn: (a: A) => Promise<CallToolResult>) {
  return async (a: A): Promise<CallToolResult> => {
    try {
      return await fn(a);
    } catch (e) {
      if (e instanceof ReportError) return fail(e.message);
      const code = (e as NodeJS.ErrnoException)?.code;
      if (code === 'ENOENT') return fail('File not found. Use list_reports to see available reports.');
      return fail(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

export function createReportsServer(opts: { outputDir: string }): McpServer {
  const dir = path.resolve(opts.outputDir);
  const server = new McpServer({ name: 'reports', version: '0.2.0' });

  server.registerTool(
    'ping',
    {
      title: 'Ping',
      description: 'Health check for the reports server. Returns "pong".',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    async () => text('pong'),
  );

  server.registerTool(
    'create_report',
    {
      title: 'Create report',
      description:
        'Create a structured report document (Markdown and/or Word .docx) from data you already gathered, e.g. from other tools. ' +
        'Provide a title, optional summary, and sections (each with heading, markdown body and/or a table); optionally list data sources. ' +
        'Saved in the reports output folder; returns absolute file paths. Refuses to overwrite existing files unless overwrite=true.',
      inputSchema: {
        title: z.string().min(1).describe('Report title'),
        summary: z.string().optional().describe('Short executive summary'),
        sections: z.array(sectionSchema).describe('Ordered report sections'),
        format: z.enum(['md', 'docx', 'both']).optional().describe('Output format (default both)'),
        filename: z.string().optional().describe('Base file name WITHOUT extension (default: slug of title + timestamp)'),
        overwrite: z.boolean().optional().describe('Allow replacing existing files (default false)'),
        sources: z.array(z.string()).optional().describe('Where the data came from, e.g. "GitHub: owner/repo"'),
      },
      outputSchema: { files: z.array(z.string()).describe('Absolute paths of written files') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    wrap(async (a) => {
      const format = a.format ?? 'both';
      // models often include an extension anyway; strip it instead of failing the call
      const base = a.filename ? a.filename.trim().replace(/\.(md|docx)$/i, '') : `${slugify(a.title)}-${timestamp()}`;
      validateName(base);
      const exts = format === 'both' ? ['md', 'docx'] : [format];
      const targets = exts.map((e) => resolveReportFile(dir, `${base}.${e}`));
      if (!a.overwrite) {
        for (const t of targets)
          if (await exists(t.full))
            throw new ReportError(`"${t.name}" already exists. Choose another filename or pass overwrite=true to replace it.`);
      }
      await mkdir(dir, { recursive: true });
      const now = new Date();
      const input = { title: a.title, summary: a.summary, sections: a.sections, sources: a.sources };
      for (const t of targets) {
        if (t.ext === 'md') await writeFile(t.full, reportToMarkdown(input, now), 'utf8');
        else await writeFile(t.full, await reportToDocx(input, now));
      }
      const files = targets.map((t) => t.full);
      return {
        content: [{ type: 'text', text: `Report created:\n${files.join('\n')}` }],
        structuredContent: { files },
      };
    }),
  );

  server.registerTool(
    'list_reports',
    {
      title: 'List reports',
      description: 'List report files (.md and .docx) in the reports output folder with size and modified time, newest first.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    wrap(async () => {
      if (!(await exists(dir))) return text('No reports yet.');
      const out: { name: string; format: string; sizeBytes: number; modified: string; mtime: number }[] = [];
      for (const name of await readdir(dir)) {
        const ext = path.extname(name).slice(1).toLowerCase();
        if (ext !== 'md' && ext !== 'docx') continue;
        const s = await stat(path.join(dir, name));
        if (!s.isFile()) continue;
        out.push({ name, format: ext, sizeBytes: s.size, modified: s.mtime.toISOString(), mtime: s.mtimeMs });
      }
      out.sort((x, y) => y.mtime - x.mtime);
      if (!out.length) return text('No reports yet.');
      return text(
        `${out.length} report file(s) in ${dir}:\n` +
          out.map((o) => `- ${o.name} (${o.format}, ${o.sizeBytes} bytes, modified ${o.modified})`).join('\n'),
      );
    }),
  );

  server.registerTool(
    'read_report',
    {
      title: 'Read report',
      description:
        'Read the Markdown content of an existing report by filename (must end in .md). .docx files cannot be read; read the .md twin instead.',
      inputSchema: { filename: z.string().describe('Report file name, e.g. "weekly-status.md"') },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    wrap(async ({ filename }: { filename: string }) => {
      const f = resolveReportFile(dir, filename);
      if (f.ext === 'docx')
        throw new ReportError(
          `Reading .docx is not supported. Read the Markdown version instead (e.g. "${f.name.replace(/\.docx$/i, '.md')}") if it exists; use list_reports to check.`,
        );
      return text(await readFile(f.full, 'utf8'));
    }),
  );

  server.registerTool(
    'append_section',
    {
      title: 'Append section to report',
      description:
        'Append a new section (heading, markdown body, optional table) to the end of an existing Markdown report (.md only). Does not modify the .docx twin.',
      inputSchema: {
        filename: z.string().describe('Existing report file name ending in .md'),
        heading: z.string().min(1),
        body: z.string().optional().describe('Markdown body'),
        table: tableSchema.optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    wrap(async (a: { filename: string; heading: string; body?: string; table?: z.infer<typeof tableSchema> }) => {
      const f = resolveReportFile(dir, a.filename, ['md']);
      if (!(await exists(f.full))) throw new ReportError(`"${f.name}" does not exist. Use list_reports or create_report first.`);
      const existing = await readFile(f.full, 'utf8');
      const sep = existing.endsWith('\n') ? '\n' : '\n\n';
      await appendFile(f.full, `${sep}${sectionToMarkdown(a)}\n`, 'utf8');
      return text(`Appended section "${a.heading}" to ${f.full}`);
    }),
  );

  server.registerTool(
    'delete_report',
    {
      title: 'Delete report',
      description: 'Permanently delete one report file (.md or .docx) by filename. Deletes only that file, not its twin.',
      inputSchema: { filename: z.string().describe('File name including extension') },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    wrap(async ({ filename }: { filename: string }) => {
      const f = resolveReportFile(dir, filename);
      await unlink(f.full);
      return text(`Deleted ${f.full}`);
    }),
  );

  return server;
}
