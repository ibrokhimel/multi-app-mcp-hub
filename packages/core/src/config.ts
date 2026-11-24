import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { RegistryFileSchema, ServerConfigSchema, type ServerConfig, type ServerConfigInput } from './types.js';
import { MissingVariablesError, substitute, type Variables } from './variables.js';

export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistryError';
  }
}

function formatZodIssues(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  return error.issues.map((i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`).join('; ');
}

/** Validates one server config (e.g. from the "Add server" form). Throws RegistryError with readable messages. */
export function parseServerConfig(input: unknown): ServerConfig {
  const parsed = ServerConfigSchema.safeParse(input);
  if (!parsed.success) throw new RegistryError(`Invalid server config — ${formatZodIssues(parsed.error)}`);
  return parsed.data;
}

export function loadRegistry(path: string): ServerConfig[] {
  if (!existsSync(path)) return [];
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new RegistryError(`Could not parse ${path}: ${(e as Error).message}`);
  }
  const parsed = RegistryFileSchema.safeParse(json);
  if (!parsed.success) throw new RegistryError(`Invalid registry ${path} — ${formatZodIssues(parsed.error)}`);
  const ids = new Set<string>();
  for (const s of parsed.data.servers) {
    if (ids.has(s.id)) throw new RegistryError(`Duplicate server id "${s.id}" in ${path}`);
    ids.add(s.id);
  }
  return parsed.data.servers;
}

/** Atomic write: temp file + rename, so a crash never leaves a half-written registry. */
export function saveRegistry(path: string, servers: ServerConfigInput[], comment?: string): void {
  const body = JSON.stringify({ ...(comment ? { $comment: comment } : {}), servers }, null, 2) + '\n';
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, body, 'utf8');
  renameSync(tmp, path);
}

export function readRegistryComment(path: string): string | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const json = JSON.parse(readFileSync(path, 'utf8')) as { $comment?: unknown };
    return typeof json.$comment === 'string' ? json.$comment : undefined;
  } catch {
    return undefined;
  }
}

/** Server config with all `${VAR}` placeholders resolved, ready to launch. */
export type ResolvedServer =
  | { id: string; transport: 'stdio'; command: string; args: string[]; env?: Record<string, string> }
  | { id: string; transport: 'http'; url: string; headers?: Record<string, string> };

/**
 * Resolves placeholders and normalises the launch command for the platform.
 * On Windows, `npx`/`npm` are .cmd shims that cannot be spawned without a shell,
 * so they are wrapped as `cmd /c npx ...`.
 */
export function resolveServer(cfg: ServerConfig, vars: Variables, platform = process.platform): ResolvedServer {
  const missing = new Set<string>();
  const sub = (v: string) => substitute(v, vars, missing);
  const subRecord = (r?: Record<string, string>) =>
    r ? Object.fromEntries(Object.entries(r).map(([k, v]) => [k, sub(v)])) : undefined;

  let resolved: ResolvedServer;
  if (cfg.transport === 'stdio') {
    let command = sub(cfg.command);
    let args = cfg.args.map(sub);
    if (platform === 'win32' && /^(npx|npm|pnpm|yarn)$/i.test(command)) {
      args = ['/c', command, ...args];
      command = 'cmd';
    }
    resolved = { id: cfg.id, transport: 'stdio', command, args, env: subRecord(cfg.env) };
  } else {
    resolved = { id: cfg.id, transport: 'http', url: sub(cfg.url), headers: subRecord(cfg.headers) };
  }
  if (missing.size) throw new MissingVariablesError([...missing]);
  return resolved;
}
