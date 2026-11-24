import path from 'node:path';

const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

export class ReportError extends Error {}

/** Validate a bare name (no directories). Returns the trimmed name. */
export function validateName(raw: string): string {
  if (typeof raw !== 'string' || !raw.trim())
    throw new ReportError('Filename is empty. Provide a plain file name such as "weekly-status.md".');
  if (/[\\/]/.test(raw) || raw.includes('..') || path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw))
    throw new ReportError(
      `Invalid filename "${raw}": directories, "..", and path separators are not allowed. Use a plain file name; files live in the reports output folder.`,
    );
  const name = raw.trim();
  if (name.length > 100) throw new ReportError('Filename too long (max 100 characters).');
  if (!/^[A-Za-z0-9 _.-]+$/.test(name))
    throw new ReportError(`Invalid filename "${raw}": only letters, digits, space, "_", "-" and "." are allowed.`);
  if (name.startsWith('.') || name.endsWith('.'))
    throw new ReportError(`Invalid filename "${raw}": must not start or end with ".".`);
  if (RESERVED.test(name.split('.')[0]!.trim()))
    throw new ReportError(`Invalid filename "${raw}": reserved Windows device name.`);
  return name;
}

/** Validate a filename that must end in .md or .docx; returns name, ext and full path inside dir. */
export function resolveReportFile(dir: string, raw: string, allowed: ('md' | 'docx')[] = ['md', 'docx']) {
  const name = validateName(raw);
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!allowed.includes(ext as 'md' | 'docx'))
    throw new ReportError(
      `Filename "${name}" must end with ${allowed.map((a) => '.' + a).join(' or ')}. Use list_reports to see available files.`,
    );
  const root = path.resolve(dir);
  const full = path.resolve(root, name);
  if (path.dirname(full) !== root) throw new ReportError(`Filename "${raw}" resolves outside the reports folder.`);
  return { name, ext: ext as 'md' | 'docx', full };
}

export function slugify(s: string): string {
  const slug = s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || 'report';
}

export function timestamp(d = new Date()): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
}
