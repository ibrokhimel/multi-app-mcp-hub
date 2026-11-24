/**
 * Contract between the Electron main process and the renderer (exposed as `window.hub` by the preload).
 * Type-only imports from mcp-core keep the renderer bundle free of Node code.
 */
import type {
  ActionRecord,
  ApprovalPolicy,
  AssistantState,
  CoreEvent,
  ServerConfigInput,
  ServerStatus,
} from 'mcp-core';

export type { ActionRecord, ApprovalPolicy, AssistantState, CoreEvent, ServerConfigInput, ServerStatus };

/** Every IPC call resolves to this, so errors cross the process boundary as readable messages. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  /** still streaming */
  partial?: boolean;
  createdAt: number;
  /** tool-call (action) ids that happened while producing this message */
  actionIds?: string[];
  /** for role=system: notice level */
  level?: 'info' | 'error';
}

export interface PendingApproval {
  id: string;
  server: string;
  tool: string;
  args: unknown;
  reason: string;
  requestedAt: number;
}

export interface LastRun {
  runId: string;
  ok: boolean;
  cancelled: boolean;
  error?: string;
  durationMs: number;
  costUsd?: number;
}

/** Full UI state; sent once on load, then kept current with `HubEvent`s. */
export interface Snapshot {
  servers: ServerStatus[];
  actions: ActionRecord[];
  messages: ChatMessage[];
  state: AssistantState;
  stateDetail?: string;
  busy: boolean;
  pendingApprovals: PendingApproval[];
  lastRun?: LastRun;
  /** absolute sandbox and reports folders (for display and "open folder") */
  paths: { root: string; sandbox: string; reports: string; registry: string };
  /** config error at startup (e.g. invalid servers.json), shown as a banner */
  startupError?: string;
}

/** Events pushed from main. `transcript` replaces the message list (cheap: small, keeps both windows in sync). */
export type HubEvent = CoreEvent | { type: 'transcript'; messages: ChatMessage[] } | { type: 'snapshot'; snapshot: Snapshot };

export type IslandMode = 'collapsed' | 'expanded';

export interface HubApi {
  getSnapshot(): Promise<Snapshot>;
  onEvent(listener: (event: HubEvent) => void): () => void;

  // assistant
  send(prompt: string): Promise<Result<void>>;
  cancel(): Promise<Result<void>>;
  approve(actionId: string, remember?: boolean): Promise<Result<boolean>>;
  deny(actionId: string): Promise<Result<boolean>>;
  newConversation(): Promise<Result<void>>;

  // servers
  addServer(config: ServerConfigInput): Promise<Result<ServerStatus>>;
  updateServer(id: string, config: ServerConfigInput): Promise<Result<ServerStatus>>;
  removeServer(id: string): Promise<Result<void>>;
  setServerEnabled(id: string, enabled: boolean): Promise<Result<ServerStatus>>;
  setApprovalPolicy(id: string, policy: ApprovalPolicy): Promise<Result<ServerStatus>>;
  reconnect(id: string): Promise<Result<ServerStatus>>;
  callTool(serverId: string, tool: string, args: Record<string, unknown>): Promise<Result<ActionRecord>>;
  /** raw JSON config of a server (for the edit form) */
  getServerConfig(id: string): Promise<Result<ServerConfigInput>>;

  // windows / shell
  showDashboard(): Promise<void>;
  toggleIsland(): Promise<void>;
  setIslandMode(mode: IslandMode): Promise<void>;
  /** opens a file/folder in the OS; only paths inside the project sandbox are allowed */
  openPath(path: string): Promise<Result<void>>;
}

declare global {
  interface Window {
    hub: HubApi;
  }
}
