import { useMemo, useState } from 'react';
import type { ServerStatus } from '../../../shared/api';
import type { ToolInfo } from 'mcp-core';
import { prettyJson, schemaSkeleton } from '../lib/format';
import { useHub } from '../store/useHub';
import { CopyButton } from './ActivityPanel';
import { Spinner } from './Icons';

interface Selected {
  server: ServerStatus;
  tool: ToolInfo;
}

function ToolBadges({ t }: { t: ToolInfo }) {
  return (
    <span className="row gap-s wrap">
      <span className={`badge ${t.readOnly ? 'badge-ok' : 'badge-warn'}`}>{t.readOnly ? 'read-only' : 'changes data'}</span>
      {t.destructive && <span className="badge badge-bad">destructive</span>}
      {t.readOnlySource === 'heuristic' && <span className="small muted">(guessed)</span>}
    </span>
  );
}

function TryIt({ sel, onClose }: { sel: Selected; onClose: () => void }) {
  const { run } = useHub();
  const { server, tool } = sel;
  const [text, setText] = useState(() => prettyJson(schemaSkeleton(tool.inputSchema)));
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<{ ok: boolean; text: string }>();
  const [parseError, setParseError] = useState<string>();

  const go = async () => {
    let args: Record<string, unknown>;
    try {
      const v: unknown = JSON.parse(text || '{}');
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('Arguments must be a JSON object.');
      args = v as Record<string, unknown>;
    } catch (e) {
      setParseError((e as Error).message);
      return;
    }
    setParseError(undefined);
    setRunning(true);
    setOutput(undefined);
    const a = await run(window.hub.callTool(server.id, tool.name, args));
    setRunning(false);
    if (a) setOutput({ ok: a.status === 'succeeded', text: a.error ?? a.resultPreview ?? `(${a.status})` });
  };

  return (
    <section className="drawer" aria-label={`Try ${tool.name}`}>
      <header className="drawer-head">
        <div className="grow">
          <div className="small muted">{server.name}</div>
          <strong className="mono">{tool.name}</strong>
        </div>
        <button className="btn btn-small" onClick={onClose}>Close</button>
      </header>
      <div className="drawer-body">
        {tool.description && <p className="small muted">{tool.description}</p>}
        <ToolBadges t={tool} />
        <label className="field">
          <span>Arguments (JSON)</span>
          <textarea className="mono" rows={8} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
        </label>
        {parseError && <p className="form-error" role="alert">{parseError}</p>}
        <p className="hint">Runs immediately on {server.name}, without an approval prompt. Check the arguments first.</p>
        <button className="btn btn-primary" disabled={running} onClick={() => void go()}>
          {running ? <><Spinner /> Running…</> : 'Run now'}
        </button>
        {output && (
          <>
            <div className="detail-label">
              <span>{output.ok ? 'Result' : 'Error'}</span>
              <CopyButton text={output.text} />
            </div>
            <pre className={`code${output.ok ? '' : ' code-error'}`}>{output.text}</pre>
          </>
        )}
      </div>
    </section>
  );
}

export function ToolsPanel() {
  const { servers } = useHub();
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState<Selected>();

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    return servers
      .map((s) => ({
        server: s,
        tools: s.tools.filter((t) => !q || `${t.name} ${t.title ?? ''} ${t.description ?? ''} ${s.name}`.toLowerCase().includes(q)),
      }))
      .filter((g) => g.tools.length > 0);
  }, [servers, query]);

  if (sel) return <TryIt sel={sel} onClose={() => setSel(undefined)} />;

  return (
    <div className="panel-body">
      <div className="search">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search tools" aria-label="Search tools" />
      </div>
      <div className="panel-scroll">
        {groups.length === 0 && <p className="muted small pad">{servers.some((s) => s.tools.length) ? 'No tools match your search.' : 'No tools yet. Connect an application to see its tools.'}</p>}
        {groups.map(({ server, tools }) => (
          <section key={server.id} className="toolgroup" aria-label={server.name}>
            <h3 className="toolgroup-title">
              {server.name} <span className="muted">({tools.length})</span>
            </h3>
            <ul>
              {tools.map((t) => (
                <li key={t.name}>
                  <button className="tool" onClick={() => setSel({ server, tool: t })} aria-label={`Try tool ${t.name} of ${server.name}`}>
                    <span className="mono tool-name">{t.name}</span>
                    {(t.title || t.description) && <span className="small muted clamp2">{t.title ?? t.description}</span>}
                    <ToolBadges t={t} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
