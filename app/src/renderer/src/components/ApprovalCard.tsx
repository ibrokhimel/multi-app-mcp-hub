import { useEffect, useRef, useState } from 'react';
import type { PendingApproval } from '../../../shared/api';
import { prettyJson } from '../lib/format';
import { useHub } from '../store/useHub';

export function ApprovalCard({ approval, queued, compact }: { approval: PendingApproval; queued: number; compact?: boolean }) {
  const { run } = useHub();
  const [showArgs, setShowArgs] = useState(false);
  const [sending, setSending] = useState(false);
  const allowRef = useRef<HTMLButtonElement>(null);
  const args = prettyJson(approval.args);
  const long = args.split('\n').length > 6;
  const open = !long || showArgs;

  useEffect(() => {
    allowRef.current?.focus({ preventScroll: true });
  }, [approval.id]);

  const decide = async (fn: () => Promise<unknown>) => {
    setSending(true);
    await fn();
    setSending(false);
  };

  return (
    <section className={`approval${compact ? ' approval-compact' : ''}`} role="alertdialog" aria-label="Approval required" aria-describedby={`ap-${approval.id}`}>
      <header className="approval-head">
        <strong>Approval needed</strong>
        {queued > 0 && <span className="badge">+{queued} waiting</span>}
      </header>
      <p className="approval-tool">
        <span className="mono">{approval.server}</span> › <span className="mono">{approval.tool}</span>
      </p>
      <p id={`ap-${approval.id}`} className="muted small">
        {approval.reason}
      </p>
      <pre className={`code${open ? '' : ' code-collapsed'}`}>{open ? args : args.split('\n').slice(0, 3).join('\n') + '\n…'}</pre>
      {long && (
        <button className="link-btn" onClick={() => setShowArgs((v) => !v)} aria-expanded={showArgs}>
          {showArgs ? 'Show less' : 'Show all arguments'}
        </button>
      )}
      <div className="row gap">
        <button ref={allowRef} className="btn btn-primary" disabled={sending} onClick={() => decide(() => run(window.hub.approve(approval.id)))}>
          Allow
        </button>
        <button className="btn" disabled={sending} onClick={() => decide(() => run(window.hub.approve(approval.id, true)))}>
          Allow for this session
        </button>
        <button className="btn btn-danger" disabled={sending} onClick={() => decide(() => run(window.hub.deny(approval.id)))}>
          Deny
        </button>
      </div>
    </section>
  );
}
