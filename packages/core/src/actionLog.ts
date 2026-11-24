import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { ActionRecord } from './types.js';

const PREVIEW_LIMIT = 4000;

/** Turns an MCP tool result (or any value) into a short text preview for the UI and log. */
export function previewResult(result: unknown, limit = PREVIEW_LIMIT): string {
  let text: string;
  if (typeof result === 'string') {
    text = result;
  } else if (Array.isArray(result)) {
    text = result.map((b) => blockText(b)).join('\n');
  } else if (result && typeof result === 'object' && Array.isArray((result as { content?: unknown }).content)) {
    text = (result as { content: unknown[] }).content.map((b) => blockText(b)).join('\n');
  } else {
    text = safeJson(result);
  }
  return text.length > limit ? `${text.slice(0, limit)}… (${text.length - limit} more chars)` : text;
}

function blockText(block: unknown): string {
  if (block && typeof block === 'object') {
    const b = block as { type?: string; text?: string; mimeType?: string; resource?: { uri?: string } };
    if (b.type === 'text' && typeof b.text === 'string') return b.text;
    if (b.type === 'image') return `[image ${b.mimeType ?? ''}]`;
    if (b.type === 'resource') return `[resource ${b.resource?.uri ?? ''}]`;
  }
  return safeJson(block);
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2) ?? String(v);
  } catch {
    return String(v);
  }
}

/**
 * In-memory list of tool executions, persisted as JSON Lines (one snapshot per change).
 * The newest snapshot per id wins when reloading.
 */
export class ActionLog {
  private readonly records = new Map<string, ActionRecord>();

  constructor(
    private readonly filePath?: string,
    private readonly onChange?: (record: ActionRecord) => void,
    private readonly maxInMemory = 500,
  ) {
    if (filePath) this.load(filePath);
  }

  private load(filePath: string): void {
    if (!existsSync(filePath)) return;
    for (const line of readFileSync(filePath, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as ActionRecord;
        // anything still open from a previous app session never finished
        if (r.status === 'running' || r.status === 'pending_approval') {
          r.status = 'cancelled';
          r.error ??= 'App closed before the action finished';
        }
        this.records.set(r.id, r);
      } catch {
        /* skip corrupt line */
      }
    }
    this.trim();
  }

  get(id: string): ActionRecord | undefined {
    return this.records.get(id);
  }

  list(): ActionRecord[] {
    return [...this.records.values()].sort((a, b) => a.startedAt - b.startedAt);
  }

  upsert(record: ActionRecord): ActionRecord {
    this.records.set(record.id, record);
    this.trim();
    if (this.filePath) {
      try {
        mkdirSync(dirname(this.filePath), { recursive: true });
        appendFileSync(this.filePath, JSON.stringify(record) + '\n', 'utf8');
      } catch {
        /* logging must never break tool execution */
      }
    }
    this.onChange?.(record);
    return record;
  }

  update(id: string, patch: Partial<ActionRecord>): ActionRecord | undefined {
    const current = this.records.get(id);
    if (!current) return undefined;
    return this.upsert({ ...current, ...patch });
  }

  private trim(): void {
    while (this.records.size > this.maxInMemory) {
      const oldest = this.records.keys().next().value;
      if (oldest === undefined) break;
      this.records.delete(oldest);
    }
  }
}
