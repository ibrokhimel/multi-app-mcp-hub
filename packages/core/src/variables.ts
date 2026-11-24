import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type Variables = Record<string, string>;

/** Variables whose values are paths; resolved to absolute paths against the project root. */
const PATH_VARS = new Set(['FS_SANDBOX_DIR', 'REPORTS_OUTPUT_DIR', 'FREECAD_MCP_DIR']);

const DEFAULTS: Variables = {
  FS_SANDBOX_DIR: 'demo/sandbox',
  REPORTS_OUTPUT_DIR: 'demo/sandbox/output',
  FREECAD_MCP_DIR: '../01-freecad-mcp/mcp_server',
};

/** Minimal .env parser: KEY=value lines, `#` comments, optional surrounding quotes. */
export function parseDotEnv(text: string): Variables {
  const out: Variables = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** Reads the GitHub token from the logged-in `gh` CLI. Returns undefined if unavailable. */
export async function ghAuthToken(): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync('gh', ['auth', 'token'], { timeout: 10_000, windowsHide: true });
    const token = stdout.trim();
    return token || undefined;
  } catch {
    return undefined;
  }
}

export interface BuildVariablesOptions {
  rootDir: string;
  /** process environment; defaults to process.env */
  env?: NodeJS.ProcessEnv;
  /** token provider for GITHUB_TOKEN when not set; injectable for tests */
  githubToken?: () => Promise<string | undefined>;
}

/**
 * Builds the variable map used for `${VAR}` substitution in servers.json.
 * Precedence: defaults < .env file < process environment. Empty values count as unset.
 */
export async function buildVariables(opts: BuildVariablesOptions): Promise<Variables> {
  const env = opts.env ?? process.env;
  const dotEnvPath = join(opts.rootDir, '.env');
  const fromFile = existsSync(dotEnvPath) ? parseDotEnv(readFileSync(dotEnvPath, 'utf8')) : {};

  const vars: Variables = { ...DEFAULTS };
  for (const source of [fromFile, env]) {
    for (const [k, v] of Object.entries(source)) {
      if (typeof v === 'string' && v !== '') vars[k] = v;
    }
  }

  if (!vars.GITHUB_TOKEN) {
    const token = await (opts.githubToken ?? ghAuthToken)();
    if (token) vars.GITHUB_TOKEN = token;
  }

  for (const key of PATH_VARS) {
    const v = vars[key];
    if (v && !isAbsolute(v)) vars[key] = resolve(opts.rootDir, v);
  }
  vars.PROJECT_ROOT = opts.rootDir;
  return vars;
}

export class MissingVariablesError extends Error {
  constructor(public readonly missing: string[]) {
    super(`Missing configuration value${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`);
    this.name = 'MissingVariablesError';
  }
}

/** Replaces `${NAME}` placeholders. Collects missing names into `missing`. */
export function substitute(value: string, vars: Variables, missing: Set<string>): string {
  return value.replace(/\$\{([A-Z0-9_]+)\}/gi, (_, name: string) => {
    const v = vars[name];
    if (v === undefined || v === '') {
      missing.add(name);
      return '';
    }
    return v;
  });
}

/** Masks secrets for display/logging. */
export function maskSecret(value: string): string {
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 4)}••••${value.slice(-2)}`;
}
