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
  /** the model's reasoning summary for this turn, when it shared one */
  thinking?: string;
  /** how long the reasoning took (grows while it streams) */
  thinkingMs?: number;
  /** tool-call (action) ids that happened while producing this message */
  actionIds?: string[];
  /** for role=system: notice level */
  level?: 'info' | 'error';
}

/** One stored conversation, as shown in the sidebar list. */
export interface SessionMeta {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  /** user and assistant messages */
  messageCount: number;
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
  /** model for the next message; undefined = the Claude Code default */
  model?: string;
  /** reasoning effort for the next message; undefined = the model's default */
  effort?: string;
  /** YOLO mode is on: nothing waits for approval */
  yolo?: boolean;
  /** stored conversations, newest first */
  sessions: SessionMeta[];
  /** the open conversation; undefined = a new one that has no message yet */
  activeSessionId?: string;
  /** config error at startup (e.g. invalid servers.json), shown as a banner */
  startupError?: string;
}

/** Events pushed from main. `transcript` replaces the message list (cheap, and survives a renderer reload). */
export type HubEvent =
  | CoreEvent
  | { type: 'transcript'; messages: ChatMessage[] }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'sessions'; sessions: SessionMeta[]; activeSessionId?: string };


export interface HubApi {
  getSnapshot(): Promise<Snapshot>;
  onEvent(listener: (event: HubEvent) => void): () => void;

  // assistant
  send(prompt: string): Promise<Result<void>>;
  cancel(): Promise<Result<void>>;
  /** null = the Claude Code default. Applies from the next message and is saved. */
  setModel(model: string | null): Promise<Result<void>>;
  /** null = the model's default. Applies from the next message and is saved. */
  setEffort(effort: string | null): Promise<Result<void>>;
  /** YOLO mode: calls that would wait for approval run at once. Switching on also allows what is waiting. Saved. */
  setYolo(on: boolean): Promise<Result<void>>;
  /** `input` = arguments edited by the user; replaces what Claude proposed */
  approve(actionId: string, remember?: boolean, input?: Record<string, unknown>): Promise<Result<boolean>>;
  /** `reason` is told to Claude so it can change course */
  deny(actionId: string, reason?: string): Promise<Result<boolean>>;
  /** copies a dropped file into sandbox/inbox; resolves to its new absolute path */
  importFile(file: File): Promise<Result<string>>;
  /** starts an empty conversation; the current one stays in the list */
  newConversation(): Promise<Result<void>>;
  /** opens a stored conversation (refused while a run is going) */
  switchSession(id: string): Promise<Result<void>>;
  renameSession(id: string, title: string): Promise<Result<void>>;
  deleteSession(id: string): Promise<Result<void>>;
  /** brings back a conversation deleted a moment ago (Undo) */
  restoreSession(id: string): Promise<Result<void>>;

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
  /** opens a file/folder in the OS; only paths inside the project sandbox are allowed */
  openPath(path: string): Promise<Result<void>>;
}

declare global {
  interface Window {
    hub: HubApi;
  }
}
