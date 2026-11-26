export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function formatCost(usd: number): string {
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

export function prettyJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}

/** Finds absolute Windows/POSIX paths inside `roots` mentioned in free text. */
export function findPaths(text: string | undefined, roots: string[]): string[] {
  if (!text) return [];
  const norm = (p: string) => p.replace(/\\/g, '/').toLowerCase();
  const normRoots = roots.filter(Boolean).map(norm);
  if (normRoots.length === 0) return [];
  const found = new Set<string>();
  const re = /(?:[A-Za-z]:[\\/]|\/)[^\s"'<>|*?,;]+/g;
  for (const m of text.matchAll(re)) {
    const p = m[0].replace(/[.)\]}\\]+$/, '');
    if (normRoots.some((r) => norm(p).startsWith(r))) found.add(p);
  }
  return [...found];
}

/** Builds a JSON skeleton from a JSON-schema `properties` object. */
export function schemaSkeleton(schema: unknown): Record<string, unknown> {
  const props = (schema as { properties?: Record<string, { type?: string | string[]; default?: unknown }> } | undefined)
    ?.properties;
  const out: Record<string, unknown> = {};
  if (!props) return out;
  for (const [key, def] of Object.entries(props)) {
    if (def && 'default' in def) {
      out[key] = def.default;
      continue;
    }
    const t = Array.isArray(def?.type) ? def.type[0] : def?.type;
    out[key] = t === 'number' || t === 'integer' ? 0 : t === 'boolean' ? false : t === 'array' ? [] : t === 'object' ? {} : '';
  }
  return out;
}

export function parseLines(text: string, sep: '=' | ':'): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf(sep);
    if (i < 1) throw new Error(`Line "${line}" must look like KEY${sep}VALUE`);
    out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return Object.keys(out).length ? out : undefined;
}

export function joinLines(rec: Record<string, string> | undefined, sep: '=' | ':'): string {
  return Object.entries(rec ?? {})
    .map(([k, v]) => `${k}${sep === ':' ? ': ' : '='}${v}`)
    .join('\n');
}
