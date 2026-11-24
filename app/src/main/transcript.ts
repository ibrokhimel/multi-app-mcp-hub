import { randomUUID } from 'node:crypto';
import type { CoreEvent } from 'mcp-core';
import type { ChatMessage, LastRun, PendingApproval } from '../shared/api.js';

/**
 * Keeps the chat transcript, pending approvals and last-run info in the main process,
 * so the dashboard and the island always show the same conversation.
 */
export class Transcript {
  messages: ChatMessage[] = [];
  pending = new Map<string, PendingApproval>();
  lastRun?: LastRun;
  stateDetail?: string;
  private streamingId?: string;
  private runActionIds: string[] = [];

  /** Applies a core event. Returns true when the message list changed. */
  apply(e: CoreEvent): boolean {
    switch (e.type) {
      case 'message': {
        if (e.role === 'user') {
          this.runActionIds = [];
          this.streamingId = undefined;
          this.messages.push({ id: randomUUID(), role: 'user', text: e.text, createdAt: Date.now() });
          return true;
        }
        const current = this.streamingId ? this.messages.find((m) => m.id === this.streamingId) : undefined;
        if (current) {
          current.text = e.text;
          current.partial = e.partial;
          current.actionIds = [...this.runActionIds];
        } else {
          const id = randomUUID();
          this.messages.push({ id, role: 'assistant', text: e.text, partial: e.partial, createdAt: Date.now(), actionIds: [...this.runActionIds] });
          this.streamingId = id;
        }
        if (!e.partial) {
          this.streamingId = undefined;
          this.runActionIds = [];
        }
        return true;
      }
      case 'tool_call_started':
        this.runActionIds.push(e.id);
        // a tool call ends the current text block; the next text starts a new bubble
        if (this.streamingId) {
          const m = this.messages.find((x) => x.id === this.streamingId);
          if (m) m.partial = false;
          this.streamingId = undefined;
          return true;
        }
        return false;
      case 'approval_required':
        this.pending.set(e.id, { id: e.id, server: e.server, tool: e.tool, args: e.args, reason: e.reason, requestedAt: Date.now() });
        return false;
      case 'approval_resolved':
        this.pending.delete(e.id);
        return false;
      case 'state':
        this.stateDetail = e.detail;
        return false;
      case 'run_finished': {
        this.pending.clear();
        this.lastRun = { runId: e.runId, ok: e.ok, cancelled: e.cancelled, error: e.error, durationMs: e.durationMs, costUsd: e.costUsd };
        for (const m of this.messages) if (m.partial) m.partial = false;
        this.streamingId = undefined;
        if (e.cancelled) this.notice('Stopped. The task was cancelled.', 'info');
        else if (e.error) this.notice(e.error, 'error');
        return true;
      }
      default:
        return false;
    }
  }

  notice(text: string, level: 'info' | 'error'): void {
    this.messages.push({ id: randomUUID(), role: 'system', text, level, createdAt: Date.now() });
  }

  clear(): void {
    this.messages = [];
    this.pending.clear();
    this.lastRun = undefined;
    this.streamingId = undefined;
    this.runActionIds = [];
  }
}
