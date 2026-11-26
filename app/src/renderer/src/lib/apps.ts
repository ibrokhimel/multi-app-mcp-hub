import type { ActionRecord, ServerStatus, ToolInfo } from 'mcp-core';

const KNOWN: Record<string, string> = { filesystem: 'fs', github: 'gh', reports: 'rp', freecad: 'fc' };

/** Two-letter mono tag that marks an application everywhere it appears (the UI's signature detail). */
export function appTag(id: string): string {
  if (KNOWN[id]) return KNOWN[id];
  const words = id.split(/[-_.\s]+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toLowerCase();
  const consonant = id.slice(1).match(/[bcdfghjklmnpqrstvwxz]/i)?.[0] ?? id[1] ?? '';
  return (id[0] + consonant).toLowerCase();
}

export type ToolKind = 'read' | 'write' | 'delete';

export function toolKind(t: Pick<ToolInfo, 'readOnly' | 'destructive'> | undefined): ToolKind {
  if (!t) return 'write';
  return t.readOnly ? 'read' : t.destructive ? 'delete' : 'write';
}

export const KIND_LABEL: Record<ToolKind, string> = { read: 'Read only', write: 'Writes', delete: 'Deletes' };

export function serverMeta(s: ServerStatus): string {
  if (!s.enabled) return 'Disabled';
  if (s.status === 'connecting') return 'Connecting';
  if (s.status === 'error') return s.error?.split('\n')[0] ?? 'Error';
  return `${s.tools.length} ${s.tools.length === 1 ? 'tool' : 'tools'} · ${s.transport}`;
}

export function statusDot(s: ServerStatus): string {
  if (!s.enabled) return 'dot-off';
  if (s.status === 'connected') return 'dot-ok';
  if (s.status === 'error') return 'dot-bad';
  return 'dot-busy';
}

/** How a call was decided, in plain words. */
export function decisionLabel(a: ActionRecord): string {
  if (a.status === 'pending_approval') return 'Waiting for you';
  if (a.approval === 'denied' || a.status === 'denied') return 'Denied by you';
  if (a.source === 'manual') return 'Run by you';
  if (a.approval === 'user') return 'Approved by you';
  if (a.approval === 'yolo') return 'Auto-allowed (YOLO)';
  if (a.status === 'cancelled') return 'Cancelled';
  return 'Auto-allowed';
}

export function decisionDot(a: ActionRecord): string {
  if (a.status === 'pending_approval') return 'dot-wait';
  if (a.status === 'failed' || a.status === 'denied' || a.approval === 'denied') return 'dot-bad';
  if (a.status === 'running') return 'dot-busy';
  if (a.approval === 'yolo') return 'dot-wait';
  if (a.approval === 'user' || a.source === 'manual') return 'dot-ok';
  return '';
}

export function resultLine(a: ActionRecord): string {
  if (a.status === 'running') return 'Running';
  if (a.status === 'pending_approval') return 'Not run yet';
  if (a.status === 'denied' || a.approval === 'denied') return 'Nothing was run';
  if (a.status === 'cancelled') return 'Cancelled';
  const text = (a.error ?? a.resultPreview ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text || '(empty result)';
}

export function durationMs(a: ActionRecord): number | undefined {
  return a.finishedAt ? a.finishedAt - a.startedAt : undefined;
}

/** 0.4s, 2.1s, 85ms */
export function formatSeconds(ms: number): string {
  return ms < 100 ? `${Math.max(1, Math.round(ms))}ms` : `${(ms / 1000).toFixed(1)}s`;
}
