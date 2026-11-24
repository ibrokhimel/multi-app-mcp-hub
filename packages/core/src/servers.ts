import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { resolveServer, type ResolvedServer } from './config.js';
import { classifyTool } from './policy.js';
import type { ServerConfig, ServerStatus, ToolInfo } from './types.js';
import type { Variables } from './variables.js';

const CONNECT_TIMEOUT_MS = 30_000;
const STDERR_TAIL = 2_000;

interface Connection {
  client: Client;
  transport: Transport;
  stderr: string;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** Turns low-level connection errors into messages a user can act on. */
export function explainConnectError(err: unknown, server: ResolvedServer | undefined, stderr: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  const tail = stderr.trim().split('\n').slice(-3).join(' | ');
  if (/ENOENT/.test(msg) && server?.transport === 'stdio') {
    return `Command not found: "${server.command}". Check that it is installed and on PATH.`;
  }
  if (/401|unauthori[sz]ed/i.test(msg)) return 'Authentication failed (401). Check the token for this server.';
  if (/403|forbidden/i.test(msg)) return 'Access denied (403). The token lacks permission for this server.';
  if (/ENOTFOUND|EAI_AGAIN|fetch failed|ECONNREFUSED/i.test(msg)) {
    return `Cannot reach server${server?.transport === 'http' ? ` at ${server.url}` : ''}. Check your network or the URL.`;
  }
  if (/Connection closed/i.test(msg) && tail) return `Server exited during startup: ${tail}`;
  return tail ? `${msg} — ${tail}` : msg;
}

export interface ServerManagerOptions {
  rootDir: string;
  variables: Variables;
  onChange?: (servers: ServerStatus[]) => void;
  /** injectable for tests */
  connectTimeoutMs?: number;
}

/**
 * Owns one MCP client connection per enabled server, used for capability discovery,
 * health status and manual tool calls. The agent (Claude) opens its own connections
 * via the Agent SDK using the same resolved configs.
 */
export class ServerManager {
  private configs = new Map<string, ServerConfig>();
  private statuses = new Map<string, ServerStatus>();
  private connections = new Map<string, Connection>();
  /** bumps on every (re)connect so late results from a stale attempt are ignored */
  private generation = new Map<string, number>();

  constructor(private readonly opts: ServerManagerOptions) {}

  setVariables(vars: Variables): void {
    this.opts.variables = vars;
  }

  load(configs: ServerConfig[]): void {
    for (const c of configs) this.setConfig(c);
    this.emit();
  }

  getConfig(id: string): ServerConfig | undefined {
    return this.configs.get(id);
  }

  getConfigs(): ServerConfig[] {
    return [...this.configs.values()];
  }

  list(): ServerStatus[] {
    return [...this.statuses.values()];
  }

  get(id: string): ServerStatus | undefined {
    return this.statuses.get(id);
  }

  findTool(serverId: string, toolName: string): ToolInfo | undefined {
    return this.statuses.get(serverId)?.tools.find((t) => t.name === toolName);
  }

  /** Adds or replaces a config. Does not connect. */
  setConfig(cfg: ServerConfig): void {
    this.configs.set(cfg.id, cfg);
    const prev = this.statuses.get(cfg.id);
    this.statuses.set(cfg.id, {
      id: cfg.id,
      name: cfg.name,
      description: cfg.description,
      transport: cfg.transport,
      enabled: cfg.enabled,
      approval: cfg.approval,
      status: cfg.enabled ? (prev?.status === 'connected' ? 'connected' : prev?.status ?? 'connecting') : 'disabled',
      error: cfg.enabled ? prev?.error : undefined,
      serverInfo: prev?.serverInfo,
      tools: prev?.tools ?? [],
      connectedAt: prev?.connectedAt,
    });
  }

  async remove(id: string): Promise<void> {
    await this.disconnect(id);
    this.configs.delete(id);
    this.statuses.delete(id);
    this.emit();
  }

  /** Resolved launch config for every enabled server (used to configure the agent). */
  resolvedEnabled(): { resolved: ResolvedServer[]; errors: { id: string; error: string }[] } {
    const resolved: ResolvedServer[] = [];
    const errors: { id: string; error: string }[] = [];
    for (const cfg of this.configs.values()) {
      if (!cfg.enabled) continue;
      try {
        resolved.push(resolveServer(cfg, this.opts.variables));
      } catch (e) {
        errors.push({ id: cfg.id, error: (e as Error).message });
      }
    }
    return { resolved, errors };
  }

  async connectAll(): Promise<void> {
    await Promise.all([...this.configs.values()].filter((c) => c.enabled).map((c) => this.connect(c.id)));
  }

  async connect(id: string): Promise<ServerStatus> {
    const cfg = this.configs.get(id);
    if (!cfg) throw new Error(`Unknown server "${id}"`);
    await this.disconnect(id, { silent: true });
    const gen = (this.generation.get(id) ?? 0) + 1;
    this.generation.set(id, gen);

    if (!cfg.enabled) {
      this.patch(id, { status: 'disabled', error: undefined, tools: [] });
      return this.statuses.get(id)!;
    }
    this.patch(id, { status: 'connecting', error: undefined });

    let resolved: ResolvedServer | undefined;
    const conn: Connection = { client: undefined as unknown as Client, transport: undefined as unknown as Transport, stderr: '' };
    try {
      resolved = resolveServer(cfg, this.opts.variables);
      conn.transport = this.createTransport(resolved, conn);
      conn.client = new Client({ name: 'mcp-hub', version: '0.1.0' });
      await withTimeout(conn.client.connect(conn.transport), this.opts.connectTimeoutMs ?? CONNECT_TIMEOUT_MS, 'Connecting');
      const tools = await this.fetchTools(conn.client);
      if (this.generation.get(id) !== gen) {
        await conn.client.close().catch(() => {});
        return this.statuses.get(id)!;
      }
      this.connections.set(id, conn);
      conn.transport.onclose = () => {
        if (this.connections.get(id) !== conn) return;
        this.connections.delete(id);
        this.patch(id, { status: 'error', error: explainConnectError(new Error('Connection closed'), resolved, conn.stderr) });
      };
      const info = conn.client.getServerVersion();
      this.patch(id, {
        status: 'connected',
        error: undefined,
        tools,
        serverInfo: info ? { name: info.name, version: info.version } : undefined,
        connectedAt: Date.now(),
      });
    } catch (e) {
      await conn.client?.close().catch(() => {});
      if (this.generation.get(id) === gen) {
        this.patch(id, { status: 'error', error: explainConnectError(e, resolved, conn.stderr), tools: [] });
      }
    }
    return this.statuses.get(id)!;
  }

  async disconnect(id: string, { silent = false } = {}): Promise<void> {
    const conn = this.connections.get(id);
    if (!conn) return;
    this.connections.delete(id);
    await conn.client.close().catch(() => {});
    if (!silent) this.patch(id, { status: this.configs.get(id)?.enabled ? 'error' : 'disabled', error: undefined });
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.connections.keys()].map((id) => this.disconnect(id, { silent: true })));
  }

  /** Direct (manual) tool call from the UI, bypassing the agent. */
  async callTool(serverId: string, tool: string, args: Record<string, unknown>): Promise<{ ok: boolean; result: unknown }> {
    const conn = this.connections.get(serverId);
    if (!conn) throw new Error(`Server "${serverId}" is not connected`);
    const result = await conn.client.callTool({ name: tool, arguments: args });
    return { ok: !result.isError, result };
  }

  private createTransport(server: ResolvedServer, conn: Connection): Transport {
    if (server.transport === 'stdio') {
      const t = new StdioClientTransport({
        command: server.command,
        args: server.args,
        env: { ...(process.env as Record<string, string>), ...(server.env ?? {}) },
        cwd: this.opts.rootDir,
        stderr: 'pipe',
      });
      t.stderr?.on('data', (chunk: Buffer) => {
        conn.stderr = (conn.stderr + chunk.toString()).slice(-STDERR_TAIL);
      });
      return t;
    }
    return new StreamableHTTPClientTransport(new URL(server.url), {
      requestInit: { headers: server.headers ?? {} },
    });
  }

  private async fetchTools(client: Client): Promise<ToolInfo[]> {
    const tools: ToolInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await client.listTools(cursor ? { cursor } : undefined);
      for (const t of page.tools) {
        tools.push({
          name: t.name,
          title: t.title ?? t.annotations?.title,
          description: t.description,
          inputSchema: t.inputSchema,
          ...classifyTool(t.name, t.annotations),
        });
      }
      cursor = page.nextCursor;
    } while (cursor);
    return tools.sort((a, b) => a.name.localeCompare(b.name));
  }

  private patch(id: string, patch: Partial<ServerStatus>): void {
    const s = this.statuses.get(id);
    if (!s) return;
    this.statuses.set(id, { ...s, ...patch });
    this.emit();
  }

  private emit(): void {
    this.opts.onChange?.(this.list());
  }
}
