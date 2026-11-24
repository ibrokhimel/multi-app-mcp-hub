import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApprovalPolicy, ServerConfigInput } from '../../../shared/api';
import { joinLines, parseLines } from '../lib/format';
import { useHub } from '../store/useHub';
import { Modal } from './Modal';
import { POLICY_LABEL } from './policy';

interface Form {
  id: string;
  name: string;
  description: string;
  transport: 'stdio' | 'http';
  command: string;
  args: string;
  env: string;
  url: string;
  headers: string;
  approval: ApprovalPolicy;
  enabled: boolean;
}

const BLANK: Form = {
  id: '', name: '', description: '', transport: 'stdio', command: '', args: '', env: '', url: '', headers: '', approval: 'writes', enabled: true,
};

const JSON_PLACEHOLDER = `{
  "id": "my-server",
  "name": "My server",
  "transport": "stdio",
  "command": "npx",
  "args": ["-y", "some-mcp-server"]
}`;

function toForm(c: ServerConfigInput): Form {
  const f: Form = { ...BLANK, id: c.id, name: c.name, description: c.description ?? '', approval: c.approval ?? 'writes', enabled: c.enabled ?? true, transport: c.transport };
  if (c.transport === 'stdio') {
    f.command = c.command;
    f.args = (c.args ?? []).join('\n');
    f.env = joinLines(c.env, '=');
  } else {
    f.url = c.url;
    f.headers = joinLines(c.headers, ':');
  }
  return f;
}

function toConfig(f: Form): ServerConfigInput {
  const base = { id: f.id.trim(), name: f.name.trim(), ...(f.description.trim() ? { description: f.description.trim() } : {}), enabled: f.enabled, approval: f.approval };
  if (f.transport === 'stdio') {
    const env = parseLines(f.env, '=');
    return { ...base, transport: 'stdio', command: f.command.trim(), args: f.args.split('\n').map((a) => a.trim()).filter(Boolean), ...(env ? { env } : {}) };
  }
  const headers = parseLines(f.headers, ':');
  return { ...base, transport: 'http', url: f.url.trim(), ...(headers ? { headers } : {}) };
}

export function ServerDialog({ editId, onClose }: { editId?: string; onClose: () => void }) {
  const { run, notify } = useHub();
  const [tab, setTab] = useState<'form' | 'json'>('form');
  const [form, setForm] = useState<Form>(BLANK);
  const [json, setJson] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(!!editId);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!editId) return;
    void run(window.hub.getServerConfig(editId)).then((c) => {
      if (c) {
        setForm(toForm(c));
        setLoading(false);
      } else closeRef.current();
    });
  }, [editId, run]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    let config: ServerConfigInput;
    try {
      config = tab === 'json' ? (JSON.parse(json) as ServerConfigInput) : toConfig(form);
    } catch (err) {
      setError(err instanceof SyntaxError ? `Invalid JSON: ${err.message}` : (err as Error).message);
      return;
    }
    setBusy(true);
    const r = await (editId ? window.hub.updateServer(editId, config) : window.hub.addServer(config));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    notify(editId ? `Updated ${r.data.name}` : `Added ${r.data.name}`);
    onClose();
  };

  return (
    <Modal title={editId ? 'Edit application' : 'Add application'} onClose={onClose} wide>
      <div className="tabs" role="tablist">
        {(['form', 'json'] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`tab${tab === t ? ' tab-active' : ''}`} onClick={() => setTab(t)}>
            {t === 'form' ? 'Form' : 'Paste JSON'}
          </button>
        ))}
      </div>
      <form onSubmit={(e) => void submit(e)} className="form" aria-busy={loading}>
        {tab === 'json' ? (
          <label className="field">
            <span>Server JSON</span>
            <textarea className="mono" rows={12} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} placeholder={JSON_PLACEHOLDER} />
          </label>
        ) : (
          <>
            <div className="grid2">
              <label className="field">
                <span>ID</span>
                <input value={form.id} onChange={(e) => set('id', e.target.value)} disabled={!!editId} placeholder="github" required autoComplete="off" />
                <small>Lowercase letters, digits, - or _.</small>
              </label>
              <label className="field">
                <span>Name</span>
                <input value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="GitHub" required />
              </label>
            </div>
            <label className="field">
              <span>Description (optional)</span>
              <input value={form.description} onChange={(e) => set('description', e.target.value)} />
            </label>
            <fieldset className="field radios">
              <legend>Transport</legend>
              {(['stdio', 'http'] as const).map((t) => (
                <label key={t} className="radio">
                  <input type="radio" name="transport" checked={form.transport === t} onChange={() => set('transport', t)} />
                  {t === 'stdio' ? 'stdio (local command)' : 'HTTP (remote URL)'}
                </label>
              ))}
            </fieldset>
            {form.transport === 'stdio' ? (
              <>
                <label className="field">
                  <span>Command</span>
                  <input className="mono" value={form.command} onChange={(e) => set('command', e.target.value)} placeholder="npx" required />
                </label>
                <label className="field">
                  <span>Arguments (one per line)</span>
                  <textarea className="mono" rows={3} value={form.args} onChange={(e) => set('args', e.target.value)} spellCheck={false} />
                </label>
                <label className="field">
                  <span>Environment (KEY=VALUE per line)</span>
                  <textarea className="mono" rows={2} value={form.env} onChange={(e) => set('env', e.target.value)} spellCheck={false} placeholder="GITHUB_TOKEN=${GITHUB_TOKEN}" />
                </label>
              </>
            ) : (
              <>
                <label className="field">
                  <span>URL</span>
                  <input className="mono" value={form.url} onChange={(e) => set('url', e.target.value)} placeholder="https://example.com/mcp" required />
                </label>
                <label className="field">
                  <span>Headers (KEY: VALUE per line)</span>
                  <textarea className="mono" rows={2} value={form.headers} onChange={(e) => set('headers', e.target.value)} spellCheck={false} placeholder="Authorization: Bearer ${API_TOKEN}" />
                </label>
              </>
            )}
            <div className="grid2">
              <label className="field">
                <span>Approval policy</span>
                <select value={form.approval} onChange={(e) => set('approval', e.target.value as ApprovalPolicy)}>
                  {(Object.keys(POLICY_LABEL) as ApprovalPolicy[]).map((p) => (
                    <option key={p} value={p}>{POLICY_LABEL[p]}</option>
                  ))}
                </select>
              </label>
              <label className="radio check">
                <input type="checkbox" checked={form.enabled} onChange={(e) => set('enabled', e.target.checked)} />
                Enabled (connect now)
              </label>
            </div>
          </>
        )}
        <p className="hint">
          Secrets: use <span className="mono">{'${VAR}'}</span> placeholders in args, env, URL or headers. They are read from your <span className="mono">.env</span> file when connecting, so tokens never get saved in the config.
        </p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="row gap end">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy || loading}>
            {busy ? 'Connecting…' : editId ? 'Save changes' : 'Add application'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
