import { Switch } from '@base-ui/react/switch';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import clsx from 'clsx';
import { Play, Plus, Search, TriangleAlert, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApprovalPolicy, ServerStatus } from '../../../shared/api';
import type { ToolInfo } from 'mcp-core';
import { RightToggle, SidebarToggle } from '../components/PanelToggles';
import { AppMenu, RemoveDialog } from '../components/AppActions';
import { POLICIES } from '../components/ServerDialog';
import { AppTag, CopyButton, Kbd } from '../components/ui';
import { KIND_LABEL, serverMeta, toolKind } from '../lib/apps';
import { plainKey } from '../lib/keys';
import { useNav } from '../lib/nav';
import { load, save } from '../lib/persist';
import { useHub } from '../store/useHub';

// ---------- schema-driven form ----------

interface Prop {
  type?: string | string[];
  description?: string;
  enum?: unknown[];
  default?: unknown;
}

type FieldKind = 'string' | 'number' | 'boolean' | 'enum' | 'json';

function fieldKind(p: Prop): FieldKind {
  if (p.enum?.length) return 'enum';
  const t = Array.isArray(p.type) ? p.type.find((x) => x !== 'null') : p.type;
  if (t === 'string') return 'string';
  if (t === 'number' || t === 'integer') return 'number';
  if (t === 'boolean') return 'boolean';
  return 'json';
}

function schemaOf(tool: ToolInfo): { props: [string, Prop][]; required: Set<string> } {
  const s = (tool.inputSchema ?? {}) as { properties?: Record<string, Prop>; required?: string[] };
  return { props: Object.entries(s.properties ?? {}), required: new Set(s.required ?? []) };
}

function initialValues(tool: ToolInfo): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, p] of schemaOf(tool).props) {
    const d = p.default;
    out[k] = d === undefined ? (fieldKind(p) === 'boolean' ? 'false' : '') : typeof d === 'string' ? d : JSON.stringify(d);
  }
  return out;
}

/** Form values from real arguments (Run again from Activity), falling back to the defaults. */
function valuesFromArgs(tool: ToolInfo, args: unknown): Record<string, string> {
  const out = initialValues(tool);
  if (!args || typeof args !== 'object' || Array.isArray(args)) return out;
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    if (k in out) out[k] = typeof v === 'string' ? v : JSON.stringify(v);
  }
  return out;
}

const tryKey = (serverId: string, tool: string) => `try:${serverId}/${tool}`;

/** Prefilled args win, then the values used last time for this tool, then the schema defaults. */
function startValues(serverId: string, tool: ToolInfo, prefill?: unknown): Record<string, string> {
  if (prefill !== undefined) return valuesFromArgs(tool, prefill);
  return { ...initialValues(tool), ...load<Record<string, string>>(tryKey(serverId, tool.name), {}) };
}

function buildArgs(tool: ToolInfo, values: Record<string, string>): Record<string, unknown> {
  const { props, required } = schemaOf(tool);
  const args: Record<string, unknown> = {};
  for (const [k, p] of props) {
    const raw = values[k] ?? '';
    const kind = fieldKind(p);
    if (raw.trim() === '' && kind !== 'boolean') {
      if (required.has(k)) throw new Error(`${k} is required`);
      continue;
    }
    if (kind === 'string') args[k] = raw;
    else if (kind === 'enum') args[k] = p.enum!.find((e) => String(e) === raw) ?? raw;
    else if (kind === 'number') {
      const n = Number(raw);
      if (Number.isNaN(n)) throw new Error(`${k} must be a number`);
      args[k] = n;
    } else if (kind === 'boolean') args[k] = raw === 'true';
    else {
      try {
        args[k] = JSON.parse(raw);
      } catch {
        throw new Error(`${k} must be valid JSON`);
      }
    }
  }
  return args;
}

function TryPanel({ server, tool, prefill }: { server: ServerStatus; tool: ToolInfo; prefill?: { args?: unknown; n: number } }) {
  const { run } = useHub();
  const [values, setValues] = useState(() => startValues(server.id, tool, prefill?.args));
  const [error, setError] = useState<string>();
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<{ ok: boolean; text: string }>();
  const { props, required } = schemaOf(tool);
  const kind = toolKind(tool);

  useEffect(() => {
    setValues(startValues(server.id, tool, prefill?.args));
    setOutput(undefined);
    setError(undefined);
  }, [tool, server.id, prefill]);

  const go = async () => {
    let args: Record<string, unknown>;
    try {
      args = buildArgs(tool, values);
    } catch (e) {
      return setError((e as Error).message);
    }
    setError(undefined);
    save(tryKey(server.id, tool.name), values);
    setRunning(true);
    setOutput(undefined);
    const a = await run(window.hub.callTool(server.id, tool.name, args));
    setRunning(false);
    if (a) setOutput({ ok: a.status === 'succeeded', text: a.error ?? a.resultPreview ?? `(${a.status})` });
  };

  return (
    <aside
      className="side-panel"
      aria-label={`Try ${tool.name}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !running) {
          e.preventDefault();
          void go();
        }
      }}
    >
      <div className="try detail-enter" key={`${server.id}/${tool.name}`}>
        <div className="detail-title">
          <div className="step-top">
            <AppTag id={server.id} />
            <span className="mono">{tool.name}</span>
          </div>
          {tool.description && <p className="small t2" style={{ lineHeight: '18px' }}>{tool.description}</p>}
        </div>
        {props.length === 0 && <p className="small t3">This tool takes no arguments</p>}
        {props.map(([k, p]) => {
          const fk = fieldKind(p);
          const v = values[k] ?? '';
          const set = (x: string) => setValues((s) => ({ ...s, [k]: x }));
          return (
            <label key={k} className="field">
              <span className="field-label">
                <span className="mono small">{k}</span>
                <span className="small t3">{required.has(k) ? 'required' : 'optional'}</span>
              </span>
              {fk === 'boolean' ? (
                <Switch.Root className="switch" checked={v === 'true'} onCheckedChange={(c) => set(String(c))}>
                  <Switch.Thumb className="switch-thumb" />
                </Switch.Root>
              ) : fk === 'enum' ? (
                <select className="input" value={v} onChange={(e) => set(e.target.value)}>
                  {!required.has(k) && <option value="">(not set)</option>}
                  {p.enum!.map((e) => <option key={String(e)} value={String(e)}>{String(e)}</option>)}
                </select>
              ) : fk === 'json' ? (
                <textarea className="textarea mono" rows={4} value={v} onChange={(e) => set(e.target.value)} spellCheck={false} placeholder="JSON" />
              ) : (
                <input className="input mono" inputMode={fk === 'number' ? 'decimal' : undefined} value={v} onChange={(e) => set(e.target.value)} spellCheck={false} />
              )}
              {p.description && <span className="field-help">{p.description}</span>}
            </label>
          );
        })}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="try-actions">
          <button className="btn btn-primary" disabled={running || !server.enabled || server.status !== 'connected'} onClick={() => void go()}>
            {running ? <span className="spinner" /> : <Play />} Run tool
          </button>
          <span className="small t3"><Kbd>Ctrl Enter</Kbd></span>
        </div>
        {kind === 'read' ? (
          <p className="small t3">Read only. Runs right away</p>
        ) : (
          <p className={clsx('try-warn small', kind === 'delete' && 'bad')}>
            <TriangleAlert /> {kind === 'delete' ? 'Deletes data.' : 'Changes data.'} Runs right away, no approval prompt
          </p>
        )}
        {output && (
          <div className="detail-block detail-enter">
            <div className="section-label">{output.ok ? 'Result' : 'Error'} <CopyButton text={output.text} label="Copy result" /></div>
            <pre className={clsx('code', !output.ok && 'code-error')}>{output.text}</pre>
          </div>
        )}
        <p className="small t3">Logged in Activity as run by you</p>
      </div>
    </aside>
  );
}

// ---------- page ----------

export function ToolsPage() {
  const { servers, run } = useHub();
  const nav = useNav();
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState<{ serverId: string; tool: string } | undefined>(nav.selectedTool);
  const [only, setOnly] = useState<string | undefined>(nav.toolFilter);
  const search = useRef<HTMLInputElement>(null);
  const [removing, setRemoving] = useState<ServerStatus>();

  useEffect(() => {
    const target = nav.selectedTool;
    if (!target) return;
    setSel(target);
    setQuery('');
    setOnly(undefined);
    requestAnimationFrame(() => document.getElementById(`tool-${target.serverId}-${target.tool}`)?.scrollIntoView({ block: 'center' }));
  }, [nav.selectedTool]);

  useEffect(() => setOnly(nav.toolFilter), [nav.toolFilter]);
  // a selection from another application would sit next to a list that no longer shows it
  useEffect(() => {
    if (only) setSel((cur) => (cur && cur.serverId !== only ? undefined : cur));
  }, [only]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return servers
      .filter((s) => !only || s.id === only)
      .map((s) => ({
        server: s,
        tools: s.tools.filter((t) => !q || `${t.name} ${t.title ?? ''} ${t.description ?? ''} ${s.name}`.toLowerCase().includes(q)),
      }));
  }, [servers, query, only]);

  // keyboard: arrows or J K move through the visible tools, / searches
  const flat = useMemo(() => groups.flatMap((g) => g.tools.map((t) => ({ serverId: g.server.id, tool: t.name }))), [groups]);
  const keys = useRef({ flat, sel });
  keys.current = { flat, sel };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!plainKey(e)) return;
      if (e.key === '/') {
        e.preventDefault();
        search.current?.focus();
        return;
      }
      const dir = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
      const { flat: f, sel: cur } = keys.current;
      if (!dir || !f.length) return;
      e.preventDefault();
      const i = cur ? f.findIndex((x) => x.serverId === cur.serverId && x.tool === cur.tool) : -1;
      const next = f[Math.max(0, Math.min(f.length - 1, i + dir))];
      setSel(next);
      document.getElementById(`tool-${next.serverId}-${next.tool}`)?.scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const total = servers.reduce((n, s) => n + s.tools.length, 0);
  const selServer = servers.find((s) => s.id === sel?.serverId);
  const selTool = selServer?.tools.find((t) => t.name === sel?.tool);
  const onlyServer = servers.find((s) => s.id === only);
  const prefill = nav.selectedTool && sel && nav.selectedTool.serverId === sel.serverId && nav.selectedTool.tool === sel.tool ? nav.selectedTool : undefined;

  return (
    <div className="main">
      <header className="page-head">
        <SidebarToggle />
        <h1 className="page-title" tabIndex={-1}>Tools</h1>
        <span className="page-sub grow">{total} tools from {servers.filter((s) => s.tools.length).length} applications</span>
        {onlyServer && (
          <span className="filter-chip">
            <AppTag id={onlyServer.id} size="sm" /> {onlyServer.name}
            <button
              className="btn icon-btn"
              aria-label="Show all applications"
              onClick={() => {
                setOnly(undefined);
                nav.showServer(undefined);
              }}
            >
              <X />
            </button>
          </span>
        )}
        <label className="search">
          <Search />
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (query ? setQuery('') : e.currentTarget.blur())}
            placeholder="Search tools"
            aria-label="Search tools"
          />
          <Kbd>/</Kbd>
        </label>
        <button className="btn btn-secondary" onClick={() => nav.openServerDialog()}>
          <Plus /> Add application
        </button>
        <RightToggle />
      </header>
      <div className="split">
        <div className="tool-list">
          {groups.map(({ server: s, tools }) => (
            <section key={s.id} aria-labelledby={`group-${s.id}`}>
              <div className="group-head">
                <AppTag id={s.id} />
                <div className="grow">
                  <h2 className="group-name" id={`group-${s.id}`}>{s.name}</h2>
                  <p className={clsx('group-meta ellipsis', s.status === 'error' && 'bad')} title={s.error}>{s.description ? `${s.description} · ` : ''}{serverMeta(s)}</p>
                </div>
                <ToggleGroup className="seg" value={[s.approval]} onValueChange={(v) => v[0] && void run(window.hub.setApprovalPolicy(s.id, v[0] as ApprovalPolicy))} aria-label={`Approvals for ${s.name}`}>
                  {POLICIES.map((p) => (
                    <Toggle key={p.value} value={p.value} className="seg-item" title={p.description}>
                      {p.short}
                    </Toggle>
                  ))}
                </ToggleGroup>
                <Switch.Root className="switch" checked={s.enabled} onCheckedChange={(c) => void run(window.hub.setServerEnabled(s.id, c))} aria-label={`${s.name} enabled`}>
                  <Switch.Thumb className="switch-thumb" />
                </Switch.Root>
                <AppMenu s={s} busy={s.status === 'connecting'} onRemove={() => setRemoving(s)} />
              </div>
              {tools.length === 0 ? (
                <p className="small t3" style={{ padding: '4px 12px' }}>{query ? 'No matching tools' : s.enabled ? 'No tools yet' : 'Enable it to load its tools'}</p>
              ) : (
                <ul role="listbox" aria-label={`${s.name} tools`}>
                  {tools.map((t) => {
                    const k = toolKind(t);
                    return (
                      <li key={t.name}>
                        <button
                          id={`tool-${s.id}-${t.name}`}
                          className="tool-row"
                          role="option"
                          aria-selected={sel?.serverId === s.id && sel.tool === t.name}
                          onClick={() => setSel({ serverId: s.id, tool: t.name })}
                        >
                          <span className="mono small ellipsis">{t.name}</span>
                          <span className="small t2 ellipsis">{t.title ?? t.description}</span>
                          <span className={clsx('tool-kind', k === 'write' && 'tool-kind-write', k === 'delete' && 'tool-kind-delete')} title={t.readOnlySource === 'heuristic' ? 'Guessed from the tool name' : 'Declared by the server'}>
                            {KIND_LABEL[k]}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ))}
          {servers.length === 0 && <p className="table-empty">No applications yet. Use Add application above</p>}
          <RemoveDialog server={removing} onClose={() => setRemoving(undefined)} />
        </div>
        {selServer && selTool ? (
          <TryPanel server={selServer} tool={selTool} prefill={prefill} />
        ) : (
          <aside className="side-panel">
            <p className="trace-empty">Pick a tool to see its inputs and run it by hand. Manual runs are logged in Activity</p>
          </aside>
        )}
      </div>
    </div>
  );
}
