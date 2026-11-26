import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import clsx from 'clsx';
import { Check, ExternalLink, MessageSquare, Play, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import type { ActionRecord, ServerStatus } from '../../../shared/api';
import { RightToggle, SidebarToggle } from '../components/PanelToggles';
import { AppTag, CopyButton, Kbd } from '../components/ui';
import { decisionDot, decisionLabel, durationMs, formatSeconds, resultLine, toolKind } from '../lib/apps';
import { findPaths, formatTime, prettyJson } from '../lib/format';
import { plainKey } from '../lib/keys';
import { useNav } from '../lib/nav';
import { load, save } from '../lib/persist';
import { useHub } from '../store/useHub';

type Filter = 'all' | 'needs' | 'failed' | 'writes';

function kindOf(a: ActionRecord, servers: ServerStatus[]) {
  return toolKind(servers.find((s) => s.id === a.server)?.tools.find((t) => t.name === a.tool));
}

function Detail({ a }: { a: ActionRecord | undefined }) {
  const { servers, paths, run } = useHub();
  const nav = useNav();
  if (!a) return <aside className="side-panel"><p className="trace-empty">Select an action to see its arguments and result</p></aside>;
  const server = servers.find((s) => s.id === a.server);
  const ms = durationMs(a);
  const result = a.error ?? a.resultPreview;
  const files = findPaths(`${result ?? ''} ${JSON.stringify(a.args)}`, [paths.sandbox, paths.reports]);
  const ok = a.status === 'succeeded';
  const bad = a.status === 'failed' || a.status === 'denied';
  const canRun = !!server?.tools.some((t) => t.name === a.tool);
  return (
    <aside className="side-panel" aria-label="Action details">
      {/* keyed so a new selection fades in instead of swapping text in place */}
      <div className="detail detail-enter" key={a.id}>
        <div className="detail-title">
          <div className="step-top">
            <AppTag id={a.server} />
            <span className="mono">{a.tool}</span>
          </div>
          <div className="detail-state">
            {ok ? <Check className="ok" /> : bad ? <X className="bad" /> : <span className={clsx('dot', decisionDot(a))} />}
            {a.status === 'pending_approval' ? 'Waiting' : a.status.replace('_', ' ')} · {decisionLabel(a).toLowerCase()}
            {a.edited && ', arguments edited'}
            {ms !== undefined && ` · ${formatSeconds(ms)}`}
          </div>
          <div className="small t3">{server?.name ?? a.server} · {new Date(a.startedAt).toLocaleString()}</div>
        </div>
        <div className="detail-actions">
          <button className="btn btn-secondary btn-sm" disabled={!canRun} title={canRun ? undefined : 'This tool is no longer available'} onClick={() => nav.showTool(a.server, a.tool, a.args)}>
            <Play /> Run again
          </button>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => nav.prefill(`About the ${a.tool} call in ${server?.name ?? a.server} at ${formatTime(a.startedAt)} (${a.status}): `)}
          >
            <MessageSquare /> Ask about this
          </button>
        </div>
        {a.denyReason && (
          <div className="detail-block">
            <div className="section-label">Your reason</div>
            <p className="small">{a.denyReason}</p>
          </div>
        )}
        <div className="detail-block">
          <div className="section-label">{a.edited ? 'Arguments, as you edited them' : 'Arguments'} <CopyButton text={prettyJson(a.args)} label="Copy arguments" /></div>
          <pre className="code">{prettyJson(a.args)}</pre>
        </div>
        {a.edited && a.originalArgs !== undefined && (
          <div className="detail-block">
            <div className="section-label">Claude proposed</div>
            <pre className="code t3">{prettyJson(a.originalArgs)}</pre>
          </div>
        )}
        {result !== undefined && (
          <div className="detail-block">
            <div className="section-label">{a.error ? 'Error' : 'Result'} <CopyButton text={result} label="Copy result" /></div>
            <pre className={clsx('code', a.error && 'code-error')}>{result}</pre>
          </div>
        )}
        {files.map((f) => (
          <button key={f} className="btn btn-secondary" style={{ justifyContent: 'flex-start' }} onClick={() => void run(window.hub.openPath(f))}>
            <ExternalLink /> <span className="ellipsis">Open {f.split(/[\\/]/).pop()}</span>
          </button>
        ))}
      </div>
    </aside>
  );
}

const FILTERS: [Filter, string][] = [['all', 'All'], ['needs', 'Needs you'], ['failed', 'Failed'], ['writes', 'Writes']];

export function ActivityPage() {
  const { actions, servers } = useHub();
  const nav = useNav();
  const [filter, setFilter] = useState<Filter>(() => load<Filter>('activity.filter', 'all'));
  const [apps, setApps] = useState<string[]>(() => load<string[]>('activity.apps', []));
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | undefined>(nav.selectedAction?.id);
  const [flash, setFlash] = useState<{ id: string; n: number }>();
  const list = useRef<VirtuosoHandle>(null);
  const search = useRef<HTMLInputElement>(null);
  const mountedAt = useRef(Date.now());

  useEffect(() => save('activity.filter', filter), [filter]);
  useEffect(() => save('activity.apps', apps), [apps]);

  // arriving from the run trace or a receipt: show that row, whatever the filters were
  useEffect(() => {
    const target = nav.selectedAction;
    if (!target) return;
    setSelected(target.id);
    setFilter('all');
    setApps([]);
    setQuery('');
    setFlash(target);
    const t = setTimeout(() => setFlash(undefined), 900);
    return () => clearTimeout(t);
  }, [nav.selectedAction]);

  const newestFirst = useMemo(() => [...actions].reverse(), [actions]);
  const counts = useMemo(
    () => ({
      all: actions.length,
      needs: actions.filter((a) => a.status === 'pending_approval').length,
      failed: actions.filter((a) => a.status === 'failed').length,
      writes: actions.filter((a) => kindOf(a, servers) !== 'read').length,
    }),
    [actions, servers],
  );
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return newestFirst.filter(
      (a) =>
        (filter === 'all' ||
          (filter === 'needs' && a.status === 'pending_approval') ||
          (filter === 'failed' && a.status === 'failed') ||
          (filter === 'writes' && kindOf(a, servers) !== 'read')) &&
        (apps.length === 0 || apps.includes(a.server)) &&
        (!q || `${a.tool} ${a.server}`.toLowerCase().includes(q)),
    );
  }, [newestFirst, filter, apps, query, servers]);

  const current = actions.find((a) => a.id === selected) ?? rows[0];
  const index = current ? rows.findIndex((a) => a.id === current.id) : -1;

  // scroll the flashed row into view once the list has the unfiltered rows
  useEffect(() => {
    if (!flash) return;
    const i = rows.findIndex((a) => a.id === flash.id);
    if (i >= 0) list.current?.scrollIntoView({ index: i, align: 'center' });
  }, [flash, rows]);

  // keyboard: ↑ ↓ / J K move, / searches
  const keys = useRef({ rows, index });
  keys.current = { rows, index };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!plainKey(e)) return;
      const { rows: r, index: i } = keys.current;
      const k = e.key;
      if (k === '/') {
        e.preventDefault();
        search.current?.focus();
        return;
      }
      const dir = k === 'ArrowDown' || k === 'j' ? 1 : k === 'ArrowUp' || k === 'k' ? -1 : 0;
      if (!dir || !r.length) return;
      e.preventDefault();
      const nextIndex = Math.max(0, Math.min(r.length - 1, (i < 0 ? -1 : i) + dir));
      setSelected(r[nextIndex].id);
      list.current?.scrollIntoView({ index: nextIndex });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const serverIds = [...new Set([...servers.map((s) => s.id), ...actions.map((a) => a.server)])];
  const name = (id: string) => servers.find((s) => s.id === id)?.name ?? id;

  return (
    <div className="main">
      <header className="page-head">
        <SidebarToggle />
        <h1 className="page-title" tabIndex={-1}>Activity</h1>
        <span className="page-sub grow">{actions.length} {actions.length === 1 ? 'action' : 'actions'} recorded</span>
        <label className="search">
          <Search />
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (query ? setQuery('') : e.currentTarget.blur())}
            placeholder="Filter by tool"
            aria-label="Filter by tool"
          />
          <Kbd>/</Kbd>
        </label>
        <RightToggle />
      </header>
      <div className="filters">
        <ToggleGroup value={[filter]} onValueChange={(v) => v[0] && setFilter(v[0] as Filter)} aria-label="Show" style={{ display: 'flex', gap: 6 }}>
          {FILTERS.map(([k, l]) => (
            <Toggle key={k} value={k} className="filter">
              {l} <span className="count">{counts[k]}</span>
            </Toggle>
          ))}
        </ToggleGroup>
        <span className="filter-sep" />
        <ToggleGroup multiple value={apps} onValueChange={(v) => setApps(v as string[])} aria-label="Applications" style={{ display: 'flex', gap: 6 }}>
          {serverIds.map((id) => (
            <Toggle key={id} value={id} className="tag-filter" aria-label={name(id)} title={name(id)}>
              <AppTag id={id} />
            </Toggle>
          ))}
        </ToggleGroup>
        {(filter !== 'all' || apps.length > 0 || query) && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setFilter('all');
              setApps([]);
              setQuery('');
            }}
          >
            Clear filters
          </button>
        )}
        <span className="grow" />
        <span className="hints" aria-hidden="true">
          <Kbd>↑</Kbd><Kbd>↓</Kbd> move
        </span>
      </div>
      <div className="split">
        <div className="table" role="grid" aria-label="Actions">
          <div className="trow trow-head" role="row">
            <span role="columnheader">Time</span>
            <span role="columnheader">Application</span>
            <span role="columnheader">Tool</span>
            <span role="columnheader">Decision</span>
            <span role="columnheader">Result</span>
            <span role="columnheader" className="cell-right">Took</span>
          </div>
          {rows.length === 0 ? (
            <p className="table-empty">{actions.length ? 'No actions match these filters' : 'Nothing yet. Tool calls from the assistant and from Tools appear here'}</p>
          ) : (
            <Virtuoso
              ref={list}
              style={{ flex: 1 }}
              data={rows}
              computeItemKey={(_, a) => a.id}
              itemContent={(_, a) => {
                const ms = durationMs(a);
                const bad = a.status === 'failed';
                // live arrivals get a faint flash; a row opened from elsewhere gets a stronger one
                const fresh = a.startedAt > mountedAt.current && Date.now() - a.startedAt < 1500;
                return (
                  <button
                    key={flash?.id === a.id ? `${a.id}-${flash.n}` : a.id}
                    className={clsx('trow trow-body', flash?.id === a.id ? 'trow-flash' : fresh && 'trow-new')}
                    role="row"
                    aria-selected={a.id === current?.id}
                    onClick={() => setSelected(a.id)}
                  >
                    <span className="mono small t3">{formatTime(a.startedAt)}</span>
                    <span className="cell-app"><AppTag id={a.server} size="sm" /><span className="ellipsis">{name(a.server)}</span></span>
                    <span className="mono small ellipsis">{a.tool}</span>
                    <span className={clsx('cell-decision', a.status === 'pending_approval' && 'wait')}>
                      <span className={clsx('dot', decisionDot(a))} />
                      <span className="ellipsis">{decisionLabel(a)}{a.edited ? ', edited' : ''}</span>
                    </span>
                    <span className={clsx('ellipsis', bad ? 'bad' : 't2')}>{resultLine(a)}</span>
                    <span className="mono small t3 cell-right">{ms !== undefined ? formatSeconds(ms) : ''}</span>
                  </button>
                );
              }}
            />
          )}
        </div>
        <Detail a={current} />
      </div>
    </div>
  );
}
