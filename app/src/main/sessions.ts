import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChatMessage, LastRun, SessionMeta } from '../shared/api.js';

export interface StoredSession {
  id: string;
  title: string;
  /** the user renamed it, so the first message no longer decides the title */
  titleEdited?: boolean;
  createdAt: number;
  updatedAt: number;
  /** Claude session behind this conversation; resuming it restores the model's context */
  sdkSessionId?: string;
  messages: ChatMessage[];
  lastRun?: LastRun;
}

const ID = /^[0-9a-f-]{36}$/;
const MAX_TITLE = 80;
const KEEP_DELETED = 10;

/** First line of the first request, shortened. */
export function titleFrom(messages: ChatMessage[]): string {
  const first = messages.find((m) => m.role === 'user')?.text.split('\n')[0].trim() ?? '';
  if (!first) return 'New conversation';
  return first.length > 60 ? `${first.slice(0, 57).trimEnd()}…` : first;
}

/**
 * One JSON file per conversation in `data/sessions/`. Files are written to a temp name first
 * and renamed, so a crash cannot leave a half-written conversation behind.
 * Deleted conversations stay in memory for a while so Undo can bring them back.
 */
export class SessionStore {
  private sessions = new Map<string, StoredSession>();
  private deleted = new Map<string, StoredSession>();

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const s = JSON.parse(readFileSync(join(dir, file), 'utf8')) as StoredSession;
        if (ID.test(s.id) && Array.isArray(s.messages)) this.sessions.set(s.id, s);
      } catch {
        // an unreadable file is skipped; it stays on disk for the user to look at
      }
    }
  }

  list(): SessionMeta[] {
    return [...this.sessions.values()]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((s) => ({ id: s.id, title: s.title, createdAt: s.createdAt, updatedAt: s.updatedAt, messageCount: s.messages.filter((m) => m.role !== 'system').length }));
  }

  get(id: string): StoredSession | undefined {
    return this.sessions.get(id);
  }

  create(): StoredSession {
    const now = Date.now();
    return { id: randomUUID(), title: 'New conversation', createdAt: now, updatedAt: now, messages: [] };
  }

  save(s: StoredSession): void {
    if (!ID.test(s.id)) throw new Error('Invalid session id');
    this.sessions.set(s.id, s);
    const file = join(this.dir, `${s.id}.json`);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(s));
    renameSync(tmp, file);
  }

  rename(id: string, title: string): void {
    const s = this.sessions.get(id);
    if (!s) throw new Error('That conversation no longer exists.');
    const t = title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE);
    if (!t) throw new Error('A conversation needs a name.');
    this.save({ ...s, title: t, titleEdited: true });
  }

  remove(id: string): void {
    const s = this.sessions.get(id);
    if (!s) return;
    this.sessions.delete(id);
    this.deleted.set(id, s);
    for (const old of [...this.deleted.keys()].slice(0, Math.max(0, this.deleted.size - KEEP_DELETED))) this.deleted.delete(old);
    const file = join(this.dir, `${id}.json`);
    if (existsSync(file)) rmSync(file);
  }

  restore(id: string): boolean {
    const s = this.deleted.get(id);
    if (!s) return false;
    this.deleted.delete(id);
    this.save(s);
    return true;
  }
}
