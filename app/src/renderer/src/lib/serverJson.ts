import type { ServerConfigInput } from '../../../shared/api';

type Loose = Record<string, unknown>;

const isObj = (v: unknown): v is Loose => !!v && typeof v === 'object' && !Array.isArray(v);

/** Claude Desktop / Cursor style entry: { command, args, env } or { url, headers }. */
function fromEntry(id: string, e: Loose): ServerConfigInput {
  const http = typeof e.url === 'string';
  return {
    id,
    name: typeof e.name === 'string' ? e.name : id,
    transport: http ? 'http' : 'stdio',
    ...(http ? { url: e.url, headers: e.headers } : { command: e.command, args: e.args, env: e.env }),
  } as ServerConfigInput;
}

/**
 * Reads a pasted server config in either of the common shapes:
 * - ours: { id, transport, command | url, ... }
 * - the `mcpServers` map used by Claude Desktop and other clients (first entry is taken)
 * Returns undefined when the text is not a server config.
 */
export function parseServerJson(text: string): { config: ServerConfigInput; more: number } | undefined {
  let v: unknown;
  try {
    v = JSON.parse(text.trim());
  } catch {
    return undefined;
  }
  if (!isObj(v)) return undefined;
  if (isObj(v.mcpServers)) {
    const entries = Object.entries(v.mcpServers).filter(([, e]) => isObj(e) && (typeof e.command === 'string' || typeof e.url === 'string'));
    if (!entries.length) return undefined;
    const [id, e] = entries[0];
    return { config: fromEntry(id, e as Loose), more: entries.length - 1 };
  }
  if (typeof v.id === 'string' && (typeof v.command === 'string' || typeof v.url === 'string')) {
    return { config: v as unknown as ServerConfigInput, more: 0 };
  }
  return undefined;
}
