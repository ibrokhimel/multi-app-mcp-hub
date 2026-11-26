import { Dialog } from '@base-ui/react/dialog';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApprovalPolicy, ServerConfigInput } from '../../../shared/api';
import { joinLines, parseLines } from '../lib/format';
import { useHub } from '../store/useHub';
import { parseServerJson } from '../lib/serverJson';

type Mode = 'stdio' | 'http' | 'json';

interface Form {
  id: string;
  name: string;
  description: string;
  command: string;
  env: string;
  url: string;
  headers: string;
  approval: ApprovalPolicy;
  enabled: boolean;
}

const BLANK: Form = { id: '', name: '', description: '', command: '', env: '', url: '', headers: '', approval: 'writes', enabled: true };

export const POLICIES: { value: ApprovalPolicy; name: string; short: string; description: string }[] = [
  { value: 'writes', name: 'Ask for writes', short: 'Ask for writes', description: 'Reads run on their own. Writes, deletes and sends wait for you' },
  { value: 'always', name: 'Always ask', short: 'Always ask', description: 'Every tool call waits for you' },
  { value: 'never', name: 'Never ask', short: 'Never ask', description: 'Only for servers you fully trust' },
];

const JSON_PLACEHOLDER = `{
  "id": "sqlite",
  "name": "SQLite",
  "transport": "stdio",
  "command": "uvx",
  "args": ["mcp-server-sqlite", "--db-path", "\${FS_SANDBOX_DIR}/notes.db"]
}`;

/** Splits a command line into words; double or single quotes keep spaces together. */
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const m of line.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

const quote = (w: string) => (/\s/.test(w) ? `"${w}"` : w);

function toForm(c: ServerConfigInput): [Form, Mode] {
  const f: Form = { ...BLANK, id: c.id, name: c.name, description: c.description ?? '', approval: c.approval ?? 'writes', enabled: c.enabled ?? true };
  if (c.transport === 'stdio') {
    f.command = [c.command, ...(c.args ?? [])].map(quote).join(' ');
    f.env = joinLines(c.env, '=');
    return [f, 'stdio'];
  }
  f.url = c.url;
  f.headers = joinLines(c.headers, ':');
  return [f, 'http'];
}

function toConfig(f: Form, mode: 'stdio' | 'http'): ServerConfigInput {
  const base = { id: f.id.trim(), name: f.name.trim(), ...(f.description.trim() ? { description: f.description.trim() } : {}), enabled: f.enabled, approval: f.approval };
  if (mode === 'stdio') {
    const [command, ...args] = splitCommand(f.command.trim());
    if (!command) throw new Error('Enter the command that starts the server.');
    const env = parseLines(f.env, '=');
    return { ...base, transport: 'stdio', command, args, ...(env ? { env } : {}) };
  }
  const headers = parseLines(f.headers, ':');
  return { ...base, transport: 'http', url: f.url.trim(), ...(headers ? { headers } : {}) };
}

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export function ServerDialog({ open, editId, initialJson, onClose }: { open: boolean; editId?: string; initialJson?: string; onClose: () => void }) {
  const { run, notify } = useHub();
  const [mode, setMode] = useState<Mode>('stdio');
  const [form, setForm] = useState<Form>(BLANK);
  const [idTouched, setIdTouched] = useState(false);
  const [json, setJson] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setError(undefined);
    setJson(initialJson ?? '');
    setIdTouched(!!editId);
    if (!editId) {
      setForm(BLANK);
      setMode(initialJson ? 'json' : 'stdio');
      return;
    }
    void run(window.hub.getServerConfig(editId)).then((c) => {
      if (!c) return closeRef.current();
      const [f, m] = toForm(c);
      setForm(f);
      setMode(m);
    });
  }, [open, editId, initialJson, run]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    let config: ServerConfigInput;
    try {
      // the JSON tab also takes the `mcpServers` shape other clients use
      config = mode === 'json' ? (parseServerJson(json)?.config ?? (JSON.parse(json) as ServerConfigInput)) : toConfig(form, mode);
    } catch (err) {
      setError(err instanceof SyntaxError ? `Invalid JSON: ${err.message}` : (err as Error).message);
      return;
    }
    setBusy(true);
    const r = await (editId ? window.hub.updateServer(editId, config) : window.hub.addServer(config));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    const s = r.data;
    if (s.status === 'error') notify(`${s.name} was saved but did not connect: ${s.error ?? 'unknown error'}`, 'error');
    else notify(s.status === 'connected' ? `${s.name} connected · ${s.tools.length} tools` : `Saved ${s.name}`);
    onClose();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="dialog">
          <form onSubmit={(e) => void submit(e)} style={{ display: 'contents' }}>
            <div className="dialog-head">
              <Dialog.Title className="dialog-title">
                {editId ? 'Edit application' : 'Add application'}
                <Dialog.Close className="btn icon-btn" aria-label="Close">
                  <X />
                </Dialog.Close>
              </Dialog.Title>
              <Dialog.Description className="dialog-desc">
                Connect any MCP server. It is saved to config/servers.json and its tools appear right away
              </Dialog.Description>
            </div>
            <div className="dialog-body">
              <ToggleGroup className="seg seg-lg" value={[mode]} onValueChange={(v) => v[0] && setMode(v[0] as Mode)} aria-label="How the server runs">
                <Toggle className="seg-item" value="stdio">Local command</Toggle>
                <Toggle className="seg-item" value="http">Remote URL</Toggle>
                {!editId && <Toggle className="seg-item" value="json">Paste JSON</Toggle>}
              </ToggleGroup>

              {mode === 'json' ? (
                <label className="field">
                  <span className="field-label">Server JSON</span>
                  <textarea className="textarea mono" rows={9} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} placeholder={JSON_PLACEHOLDER} />
                </label>
              ) : (
                <>
                  <div className="row2">
                    <label className="field grow">
                      <span className="field-label">Name</span>
                      <input
                        className="input"
                        value={form.name}
                        onChange={(e) => setForm((f) => ({ ...f, name: e.target.value, id: idTouched ? f.id : slug(e.target.value) }))}
                        placeholder="SQLite"
                        required
                        autoFocus
                      />
                    </label>
                    <label className="field" style={{ width: 160 }}>
                      <span className="field-label">ID</span>
                      <input className="input mono" value={form.id} onChange={(e) => { setIdTouched(true); set('id', e.target.value); }} disabled={!!editId} placeholder="sqlite" required autoComplete="off" />
                    </label>
                  </div>
                  {mode === 'stdio' ? (
                    <>
                      <label className="field">
                        <span className="field-label">Command</span>
                        <input className="input mono" value={form.command} onChange={(e) => set('command', e.target.value)} placeholder="uvx mcp-server-sqlite --db-path ${FS_SANDBOX_DIR}/notes.db" required spellCheck={false} />
                        <span className="field-help">{'${NAME}'} values come from .env, so secrets stay out of servers.json</span>
                      </label>
                      <label className="field">
                        <span className="field-label">Environment <span className="t3">optional, KEY=VALUE per line</span></span>
                        <textarea className="textarea mono" rows={2} value={form.env} onChange={(e) => set('env', e.target.value)} spellCheck={false} placeholder="API_TOKEN=${API_TOKEN}" />
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="field">
                        <span className="field-label">URL</span>
                        <input className="input mono" value={form.url} onChange={(e) => set('url', e.target.value)} placeholder="https://example.com/mcp" required spellCheck={false} />
                      </label>
                      <label className="field">
                        <span className="field-label">Headers <span className="t3">optional, KEY: VALUE per line</span></span>
                        <textarea className="textarea mono" rows={2} value={form.headers} onChange={(e) => set('headers', e.target.value)} spellCheck={false} placeholder="Authorization: Bearer ${API_TOKEN}" />
                        <span className="field-help">{'${NAME}'} values come from .env, so secrets stay out of servers.json</span>
                      </label>
                    </>
                  )}
                  <div className="field">
                    <span className="field-label" id="approval-label">Approvals</span>
                    <RadioGroup aria-labelledby="approval-label" value={form.approval} onValueChange={(v) => set('approval', v as ApprovalPolicy)}>
                      {POLICIES.map((p) => (
                        <label key={p.value} className="choice">
                          <Radio.Root className="radio" value={p.value} />
                          <span className="grow">
                            <span className="choice-name" style={{ display: 'block' }}>{p.name}</span>
                            <span className="choice-desc">{p.description}</span>
                          </span>
                        </label>
                      ))}
                    </RadioGroup>
                  </div>
                </>
              )}
              {error && <p className="form-error" role="alert">{error}</p>}
            </div>
            <div className="dialog-foot">
              <Dialog.Close className="btn btn-secondary" type="button">Cancel</Dialog.Close>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? <><span className="spinner" /> Connecting</> : editId ? 'Save and reconnect' : 'Add and connect'}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
