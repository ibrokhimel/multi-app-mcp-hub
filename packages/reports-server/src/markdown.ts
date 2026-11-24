/** Minimal markdown subset parser shared by the MD and DOCX writers. */
export type Inline = { text: string; bold?: boolean; code?: boolean };
export type Block =
  | { type: 'p'; inlines: Inline[] }
  | { type: 'ul'; items: Inline[][] }
  | { type: 'ol'; items: Inline[][] };

export type Cell = string | number;
export interface TableInput {
  columns: string[];
  rows: Cell[][];
}
export interface SectionInput {
  heading: string;
  body?: string;
  table?: TableInput;
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else out.push({ text: m[2]!, code: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', inlines: parseInline(para.join(' ')) });
    para = [];
  };
  for (const raw of body.replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trim();
    const ul = /^[-*]\s+(.*)$/.exec(line);
    const ol = /^\d+[.)]\s+(.*)$/.exec(line);
    if (!line) flush();
    else if (ul || ol) {
      flush();
      const type = ul ? 'ul' : 'ol';
      const item = parseInline((ul ?? ol)![1]!);
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === type) prev.items.push(item);
      else blocks.push({ type, items: [item] });
    } else para.push(line);
  }
  flush();
  return blocks;
}

const esc = (c: Cell) => String(c).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function tableToMarkdown(t: TableInput): string {
  const head = `| ${t.columns.map(esc).join(' | ')} |`;
  const sep = `| ${t.columns.map(() => '---').join(' | ')} |`;
  const rows = t.rows.map((r) => `| ${t.columns.map((_, i) => esc(r[i] ?? '')).join(' | ')} |`);
  return [head, sep, ...rows].join('\n');
}

export function sectionToMarkdown(s: SectionInput): string {
  const parts = [`## ${s.heading}`];
  if (s.body?.trim()) parts.push(s.body.trim());
  if (s.table) parts.push(tableToMarkdown(s.table));
  return parts.join('\n\n');
}

export interface ReportInput {
  title: string;
  summary?: string;
  sections: SectionInput[];
  sources?: string[];
}

export function reportToMarkdown(r: ReportInput, generatedAt: Date): string {
  const parts = [`# ${r.title}`, `_Generated: ${generatedAt.toISOString()}_`];
  if (r.summary?.trim()) parts.push(`## Summary\n\n${r.summary.trim()}`);
  for (const s of r.sections) parts.push(sectionToMarkdown(s));
  if (r.sources?.length) parts.push(`## Sources\n\n${r.sources.map((s) => `- ${s}`).join('\n')}`);
  return parts.join('\n\n') + '\n';
}
