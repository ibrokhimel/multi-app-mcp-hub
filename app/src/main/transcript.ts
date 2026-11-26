import { randomUUID } from 'node:crypto';
import type { CoreEvent } from 'mcp-core';
import type { ChatMessage, LastRun, PendingApproval } from '../shared/api.js';

/**
 * Keeps the chat transcript, pending approvals and last-run info in the main process,
 * so the window always shows the same conversation after a reload.
 */
export class Transcript {
  messages: ChatMessage[] = [];
  pending = new Map<string, PendingApproval>();
  lastRun?: LastRun;
  stateDetail?: string;
  private streamingId?: string;
  private runActionIds: string[] = [];
  /** reasoning bookkeeping for the current turn */
  private thinkBlock = -1;
  private thinkBase = '';
  private thinkStart?: number;
  private thinkFrozen = false;

  /** Applies a core event. Returns true when the message list changed. */
  apply(e: CoreEvent): boolean {
    switch (e.type) {
      case 'message': {
        if (e.role === 'user') {
          this.endTurn();
          this.messages.push({ id: randomUUID(), role: 'user', text: e.text, createdAt: Date.now() });
          return true;
        }
        const current = this.streamingId ? this.messages.find((m) => m.id === this.streamingId) : undefined;
        if (current) {
          this.freezeThinking(current);
          current.text = e.text;
          current.partial = e.partial;
          current.actionIds = [...this.runActionIds];
        } else {
          const id = randomUUID();
          this.messages.push({ id, role: 'assistant', text: e.text, partial: e.partial, createdAt: Date.now(), actionIds: [...this.runActionIds] });
          this.streamingId = id;
          this.thinkBlock = -1;
          this.thinkBase = '';
          this.thinkStart = undefined;
          this.thinkFrozen = false;
        }
        if (!e.partial) {
          this.endTurn();
        }
        return true;
      }
      case 'thinking': {
        const m = this.turn();
        if (e.block !== this.thinkBlock) {
          // a new reasoning block continues the turn's reasoning after a blank line
          this.thinkBase = m.thinking ? `${m.thinking}

` : '';
          this.thinkBlock = e.block;
        }
        m.thinking = this.thinkBase + e.text;
        // a duration only means something when the reasoning streamed in; a summary that arrives whole has none
        if (e.partial) {
          this.thinkStart ??= Date.now();
          if (!this.thinkFrozen) m.thinkingMs = Date.now() - this.thinkStart;
        }
        return true;
      }
      case 'tool_call_started': {
        this.runActionIds.push(e.id);
        let m = this.streamingId ? this.messages.find((x) => x.id === this.streamingId) : undefined;
        // a tool call ends a text block (the next text starts a new bubble) but not a turn that has no text yet
        if (m?.text) {
          m.partial = false;
          this.streamingId = undefined;
          m = undefined;
        }
        // the turn exists from the first tool, so the tool tree is live in the chat right away
        m ??= this.turn();
        this.freezeThinking(m);
        m.actionIds = [...this.runActionIds];
        return true;
      }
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
        this.endTurn();
        if (e.cancelled) this.notice('Stopped. The task was cancelled.', 'info');
        else if (e.error) this.notice(e.error, 'error');
        return true;
      }
      default:
        return false;
    }
  }

  /** The assistant turn being built; created empty when the first reasoning or tool call arrives. */
  private turn(): ChatMessage {
    const existing = this.streamingId ? this.messages.find((m) => m.id === this.streamingId) : undefined;
    if (existing) return existing;
    const m: ChatMessage = { id: randomUUID(), role: 'assistant', text: '', partial: true, createdAt: Date.now(), actionIds: [...this.runActionIds] };
    this.messages.push(m);
    this.streamingId = m.id;
    this.thinkBlock = -1;
    this.thinkBase = '';
    this.thinkStart = undefined;
    this.thinkFrozen = false;
    return m;
  }

  /** Reasoning is over once the model acts or writes; its duration stops growing. */
  private freezeThinking(m: ChatMessage): void {
    if (this.thinkFrozen || this.thinkStart === undefined) return;
    this.thinkFrozen = true;
    m.thinkingMs = Date.now() - this.thinkStart;
  }

  private endTurn(): void {
    this.streamingId = undefined;
    this.runActionIds = [];
    this.thinkStart = undefined;
    this.thinkFrozen = false;
    this.thinkBlock = -1;
    this.thinkBase = '';
  }

  notice(text: string, level: 'info' | 'error'): void {
    this.messages.push({ id: randomUUID(), role: 'system', text, level, createdAt: Date.now() });
  }

  /** Replaces the transcript with a stored conversation. */
  load(messages: ChatMessage[], lastRun?: LastRun): void {
    this.clear();
    this.messages = messages.map((m) => ({ ...m, partial: false }));
    this.lastRun = lastRun;
  }

  clear(): void {
    this.messages = [];
    this.pending.clear();
    this.lastRun = undefined;
    this.endTurn();
  }
}
