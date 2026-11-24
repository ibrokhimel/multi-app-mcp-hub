import { useEffect, useMemo, useRef, useState } from 'react';
import type { ActionRecord } from '../../../shared/api';
import { findPaths, formatDuration, formatTime, prettyJson } from '../lib/format';
import { useHub } from '../store/useHub';
import { IconChevron, IconCopy, StatusIcon, statusLabel } from './Icons';

type Filter = 'all' | 'failed' | 'approval';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'failed', label: 'Failed' },
  { id: 'approval', label: 'Needs approval' },
];

const APPROVAL_LABEL = { auto: 'auto-allowed', user: 'approved by you', denied: 'denied' } as const;

export function CopyButton({ text }: { text: string }) {
  const { notify } = useHub();
  return (
    <button
      className="icon-btn"
      aria-label="Copy to clipboard"
      title="Copy"
      onClick={() => void navigator.clipboard.writeText(text).then(() => notify('Copied'), () => notify('Copy failed', 'error'))}
    >
      <IconCopy />
    </button>
  );
}

function ActionItem({ a, open, onToggle, focused }: { a: ActionRecord; open: boolean; onToggle: () => void; focused: boolean }) {
  const { paths, run } = useHub();
  const ref = useRef<HTMLLIElement>(null);
  const output = a.error ?? a.resultPreview;
  const openable = useMemo(() => findPaths(a.resultPreview, [paths.reports, paths.sandbox]), [a.resultPreview, paths.reports, paths.sandbox]);
  const duration = a.finishedAt ? formatDuration(a.finishedAt - a.startedAt) : undefined;

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focused]);

  return (
    <li ref={ref} className={`action action-${a.status}${focused ? ' action-focused' : ''}`}>
      <button className="action-head" onClick={onToggle} aria-expanded={open}>
        <IconChevron open={open} />
        <span className="action-name">
          <span className="muted">{a.server} › </span>
          <span className="mono">{a.tool}</span>
        </span>
        <span className={`pill pill-${a.status}`}>
          <StatusIcon status={a.status} />
          {statusLabel(a.status)}
        </span>
      </button>
      <div className="action-meta small muted">
        <span className="badge">{a.source}</span>
        {a.approval && <span>{APPROVAL_LABEL[a.approval]}</span>}
        {duration && <span>{duration}</span>}
        <span>{formatTime(a.startedAt)}</span>
      </div>
      {open && (
        <div className="action-body">
          <div className="detail-label">
            <span>Arguments</span>
            <CopyButton text={prettyJson(a.args)} />
          </div>
          <pre className="code">{prettyJson(a.args)}</pre>
          {output ? (
            <>
              <div className="detail-label">
                <span>{a.error ? 'Error' : 'Result'}</span>
                <CopyButton text={output} />
              </div>
              <pre className={`code${a.error ? ' code-error' : ''}`}>{output}</pre>
            </>
          ) : (
            <p className="small muted">{a.status === 'running' ? 'Waiting for a result…' : 'No output.'}</p>
          )}
          {openable.map((p) => (
            <button key={p} className="link-btn" onClick={() => void run(window.hub.openPath(p))} title={p}>
              Open {p.split(/[\\/]/).pop()}
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

export interface ActionFocus {
  id: string;
  n: number;
}

export function ActivityPanel({ focus }: { focus?: ActionFocus }) {
  const { actions } = useHub();
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!focus) return;
    setFilter('all');
    setExpanded((s) => new Set(s).add(focus.id));
  }, [focus]);

  const list = useMemo(() => {
    const sorted = [...actions].sort((a, b) => b.startedAt - a.startedAt);
    if (filter === 'failed') return sorted.filter((a) => a.status === 'failed' || a.status === 'denied');
    if (filter === 'approval') return sorted.filter((a) => a.status === 'pending_approval' || a.approval === 'user' || a.approval === 'denied');
    return sorted;
  }, [actions, filter]);

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return (
    <div className="panel-body">
      <div className="filters" role="group" aria-label="Filter activity">
        {FILTERS.map((f) => (
          <button key={f.id} className={`chipfilter${filter === f.id ? ' on' : ''}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <ul className="panel-scroll actions" aria-label="Executed actions">
        {list.length === 0 && (
          <li className="muted small pad">{actions.length === 0 ? 'No actions yet. Tool calls appear here as they happen.' : 'Nothing matches this filter.'}</li>
        )}
        {list.map((a) => (
          <ActionItem key={a.id} a={a} open={expanded.has(a.id)} onToggle={() => toggle(a.id)} focused={a.id === focus?.id} />
        ))}
      </ul>
    </div>
  );
}
