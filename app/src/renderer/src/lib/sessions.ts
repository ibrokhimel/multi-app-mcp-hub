import type { SessionMeta } from '../../../shared/api';

const DAY = 86_400_000;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export type SessionGroup = { label: string; items: SessionMeta[] };

/** Groups the list (already newest first) into Today / Yesterday / Previous 7 days / Older. */
export function groupSessions(list: SessionMeta[], now = Date.now()): SessionGroup[] {
  const today = startOfDay(now);
  const buckets: [string, (t: number) => boolean][] = [
    ['Today', (t) => t >= today],
    ['Yesterday', (t) => t >= today - DAY && t < today],
    ['Previous 7 days', (t) => t >= today - 7 * DAY && t < today - DAY],
    ['Older', () => true],
  ];
  const out: SessionGroup[] = buckets.map(([label]) => ({ label, items: [] }));
  for (const s of list) out[buckets.findIndex(([, test]) => test(s.updatedAt))].items.push(s);
  return out.filter((g) => g.items.length > 0);
}

/** "now", "5 min", "3 h", "2 d", then the date. */
export function shortAgo(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d`;
  return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
