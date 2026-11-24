/**
 * Event contract between the MCP host core and any UI (dashboard, dynamic island, Task 02 voice shell).
 * UIs must be driven only by these events so the core stays UI-agnostic.
 */
import type { ActionRecord, ServerStatus } from './types.js';

export type AssistantState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'acting'
  | 'awaiting_approval'
  | 'error';

export interface StateEvent {
  type: 'state';
  state: AssistantState;
  detail?: string;
}

export interface ToolCallStartedEvent {
  type: 'tool_call_started';
  id: string;
  server: string;
  tool: string;
  args: unknown;
  startedAt: number;
}

export interface ToolCallFinishedEvent {
  type: 'tool_call_finished';
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
  finishedAt: number;
}

export interface ApprovalRequiredEvent {
  type: 'approval_required';
  id: string;
  server: string;
  tool: string;
  args: unknown;
  reason: string;
}

export interface ApprovalResolvedEvent {
  type: 'approval_resolved';
  id: string;
  approved: boolean;
}

export interface MessageEvent {
  type: 'message';
  role: 'user' | 'assistant';
  text: string;
  /** true while the text is still streaming */
  partial: boolean;
}

export interface ServersChangedEvent {
  type: 'servers_changed';
  servers: ServerStatus[];
}

export interface ActionUpdatedEvent {
  type: 'action_updated';
  action: ActionRecord;
}

export interface RunFinishedEvent {
  type: 'run_finished';
  runId: string;
  ok: boolean;
  cancelled: boolean;
  error?: string;
  durationMs: number;
  costUsd?: number;
}

export type CoreEvent =
  | StateEvent
  | ToolCallStartedEvent
  | ToolCallFinishedEvent
  | ApprovalRequiredEvent
  | ApprovalResolvedEvent
  | MessageEvent
  | ServersChangedEvent
  | ActionUpdatedEvent
  | RunFinishedEvent;

export type CoreEventListener = (event: CoreEvent) => void;
