import { useEffect, useRef, useState } from 'react';
import type { ApprovalPolicy, ServerStatus } from '../../../shared/api';
import { useHub } from '../store/useHub';
import { IconMore, IconPlus, IconRefresh } from './Icons';
import { Modal } from './Modal';
import { POLICY_LABEL } from './policy';
import { ServerDialog } from './ServerDialog';

const STATUS_LABEL = { connected: 'Connected', connecting: 'Connecting…', error: 'Error', disabled: 'Disabled' } as const;

function ServerCard({ s, onEdit, onRemove }: { s: ServerStatus; onEdit: () => void; onRemove: () => void }) {
  const { run } = useHub();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  return (
    <article className={`card server server-${s.status}`} aria-label={s.name}>
      <header className="server-head">
        <div className="grow">
          <h3 className="server-name">{s.name}</h3>
          <div className="row gap-s">
            <span className="badge">{s.transport}</span>
            <span className="status" role="status">
              <span className={`dot dot-${s.status}`} aria-hidden="true" />
              {STATUS_LABEL[s.status]}
            </span>
          </div>
        </div>
        <label className="switch" title={s.enabled ? 'Disable' : 'Enable'}>
          <input type="checkbox" role="switch" checked={s.enabled} aria-label={`Enable ${s.name}`} onChange={(e) => void run(window.hub.setServerEnabled(s.id, e.target.checked))} />
          <span className="switch-track" />
        </label>
      </header>
      {s.description && <p className="muted small clamp2">{s.description}</p>}
      {s.status === 'error' && s.error && <p className="server-errtext" role="alert">{s.error}</p>}
      <div className="row gap-s between">
        <span className="small muted">{s.tools.length} {s.tools.length === 1 ? 'tool' : 'tools'}</span>
        <div className="row gap-s">
          <button className="icon-btn" aria-label={`Reconnect ${s.name}`} title="Reconnect" disabled={!s.enabled || s.status === 'connecting'} onClick={() => void run(window.hub.reconnect(s.id))}>
            <IconRefresh />
          </button>
          <div className="menu-wrap" ref={menuRef}>
            <button className="icon-btn" aria-label={`More actions for ${s.name}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              <IconMore />
            </button>
            {menu && (
              <div className="menu" role="menu">
                <button role="menuitem" onClick={() => { setMenu(false); onEdit(); }}>Edit</button>
                <button role="menuitem" className="danger" onClick={() => { setMenu(false); onRemove(); }}>Remove</button>
              </div>
            )}
          </div>
        </div>
      </div>
      <label className="field inline">
        <span>Approval</span>
        <select value={s.approval} aria-label={`Approval policy for ${s.name}`} onChange={(e) => void run(window.hub.setApprovalPolicy(s.id, e.target.value as ApprovalPolicy))}>
          {(Object.keys(POLICY_LABEL) as ApprovalPolicy[]).map((p) => (
            <option key={p} value={p}>{POLICY_LABEL[p]}</option>
          ))}
        </select>
      </label>
    </article>
  );
}

export function Sidebar() {
  const { servers, run, notify } = useHub();
  const [dialog, setDialog] = useState<{ editId?: string } | null>(null);
  const [removing, setRemoving] = useState<ServerStatus | null>(null);

  const confirmRemove = async () => {
    if (!removing) return;
    const { id, name } = removing;
    setRemoving(null);
    const r = await window.hub.removeServer(id);
    if (r.ok) notify(`Removed ${name}`);
    else void run(Promise.resolve(r));
  };

  return (
    <aside className="panel sidebar" aria-label="Applications">
      <h2 className="panel-title">Applications</h2>
      <div className="panel-scroll stack">
        {servers.length === 0 && <p className="muted small">No applications yet. Add an MCP server to give the assistant tools.</p>}
        {servers.map((s) => (
          <ServerCard key={s.id} s={s} onEdit={() => setDialog({ editId: s.id })} onRemove={() => setRemoving(s)} />
        ))}
      </div>
      <div className="panel-foot">
        <button className="btn btn-block" onClick={() => setDialog({})}>
          <IconPlus /> Add application
        </button>
      </div>
      {dialog && <ServerDialog editId={dialog.editId} onClose={() => setDialog(null)} />}
      {removing && (
        <Modal title={`Remove ${removing.name}?`} onClose={() => setRemoving(null)}>
          <p className="muted">The server is disconnected and deleted from your registry. Its tools disappear from the assistant. Past activity stays in the log.</p>
          <div className="row gap end">
            <button className="btn" onClick={() => setRemoving(null)}>Cancel</button>
            <button className="btn btn-danger-solid" onClick={() => void confirmRemove()}>Remove</button>
          </div>
        </Modal>
      )}
    </aside>
  );
}
