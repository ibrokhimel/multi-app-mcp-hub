/**
 * Event contract between the MCP host core and any UI (dashboard, dynamic island, Task 02 voice shell).
 * UIs must be driven only by these events so the core stays UI-agnostic.
 */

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

export interface MessageEvent {
  type: 'message';
  role: 'user' | 'assistant';
  text: string;
  /** true while the text is still streaming */
  partial: boolean;
}

export type CoreEvent =
  | StateEvent
  | ToolCallStartedEvent
  | ToolCallFinishedEvent
  | ApprovalRequiredEvent
  | MessageEvent;

export type CoreEventListener = (event: CoreEvent) => void;
