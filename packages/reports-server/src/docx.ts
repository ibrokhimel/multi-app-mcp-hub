import {
  AlignmentType, Document, HeadingLevel, LevelFormat, Packer, Paragraph, Table, TableCell,
  TableRow, TextRun, WidthType,
} from 'docx';
import { parseBody, parseInline, type Inline, type ReportInput, type SectionInput } from './markdown.js';

const runs = (inl: Inline[]) =>
  inl.map(
    (i) =>
      new TextRun({
        text: i.text,
        bold: i.bold,
        ...(i.code ? { font: 'Consolas', shading: { fill: 'EEEEEE' } } : {}),
      }),
  );

function sectionChildren(s: SectionInput, children: (Paragraph | Table)[], nextInstance: () => number) {
  children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(s.heading)] }));
  if (s.body) {
    for (const b of parseBody(s.body)) {
      if (b.type === 'p') children.push(new Paragraph({ children: runs(b.inlines), spacing: { after: 120 } }));
      else if (b.type === 'ul')
        for (const it of b.items) children.push(new Paragraph({ children: runs(it), bullet: { level: 0 } }));
      else {
        const instance = nextInstance();
        for (const it of b.items)
          children.push(new Paragraph({ children: runs(it), numbering: { reference: 'num', level: 0, instance } }));
      }
    }
  }
  if (s.table) {
    const cell = (text: string, bold: boolean) =>
      new TableCell({ children: [new Paragraph({ children: [new TextRun({ text, bold })] })] });
    const cols = s.table.columns;
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ tableHeader: true, children: cols.map((c) => cell(c, true)) }),
          ...s.table.rows.map((r) => new TableRow({ children: cols.map((_, i) => cell(String(r[i] ?? ''), false)) })),
        ],
      }),
      new Paragraph({ children: [] }),
    );
  }
}

export async function reportToDocx(r: ReportInput, generatedAt: Date): Promise<Buffer> {
  let counter = 0;
  const nextInstance = () => ++counter;
  const children: (Paragraph | Table)[] = [
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(r.title)] }),
    new Paragraph({
      children: [new TextRun({ text: `Generated: ${generatedAt.toISOString()}`, italics: true, color: '666666' })],
    }),
  ];
  if (r.summary?.trim()) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Summary')] }));
    children.push(new Paragraph({ children: runs(parseInline(r.summary.trim())) }));
  }
  for (const s of r.sections) sectionChildren(s, children, nextInstance);
  if (r.sources?.length) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun('Sources')] }));
    for (const s of r.sources) children.push(new Paragraph({ text: s, bullet: { level: 0 } }));
  }
  const doc = new Document({
    creator: 'reports-mcp-server',
    title: r.title,
    numbering: {
      config: [
        {
          reference: 'num',
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START }],
        },
      ],
    },
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}
