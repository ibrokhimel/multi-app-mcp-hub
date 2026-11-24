import { useCallback, useEffect, useState } from 'react';
import type { IslandMode } from '../../../shared/api';
import { ApprovalCard } from '../components/ApprovalCard';
import { Composer } from '../components/Composer';
import { IconCollapse, IconDashboard, IconExpand, Spinner } from '../components/Icons';
import { Messages } from '../components/Messages';
import { stateLabel } from '../components/StatusBar';
import { useHub } from '../store/useHub';

declare global {
  interface Window {
    islandBridge?: { onMode(listener: (mode: IslandMode) => void): () => void };
  }
}

function snippet(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, ' ').replace(/[#>*_`|\-]|\[([^\]]*)\]\([^)]*\)/g, '$1 ').replace(/\s+/g, ' ').trim();
}

export function Island() {
  const { messages, state, stateDetail, pendingApprovals, actions, toasts } = useHub();
  const [mode, setModeState] = useState<IslandMode>('collapsed');

  useEffect(() => window.islandBridge?.onMode(setModeState), []);

  const setMode = useCallback((m: IslandMode) => {
    setModeState(m);
    void window.hub.setIslandMode(m);
  }, []);

  useEffect(() => {
    if (mode !== 'expanded') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMode('collapsed');
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mode, setMode]);

  const expanded = mode === 'expanded';
  const approval = pendingApprovals[0];
  const kind = approval ? 'awaiting_approval' : state;
  const running = actions.filter((a) => a.status === 'running' || a.status === 'pending_approval');
  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && m.text);
  const label = approval
    ? 'Approval needed'
    : state === 'acting' || state === 'thinking' || state === 'error'
      ? stateLabel(state, stateDetail)
      : lastAssistant
        ? snippet(lastAssistant.text)
        : stateLabel(state, stateDetail);
  const error = toasts.find((t) => t.kind === 'error');

  return (
    <div className="island-root">
      <div
        className={`pill-island${expanded ? ' pill-expanded' : ''} state-${kind}`}
        role={expanded ? 'dialog' : 'button'}
        aria-label={expanded ? 'Assistant island' : `Assistant: ${label}. Press to expand.`}
        tabIndex={expanded ? -1 : 0}
        onClick={() => !expanded && setMode('expanded')}
        onKeyDown={(e) => !expanded && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setMode('expanded'))}
      >
        <header className="island-head">
          <span className={`glyph glyph-${kind}`} aria-hidden="true" />
          <span className={`island-label${approval ? ' amber' : ''}`} role="status" aria-live="polite">
            {expanded ? stateLabel(state, stateDetail, !!approval) : label}
          </span>
          {expanded ? (
            <>
              <button className="icon-btn island-btn no-drag" onClick={() => void window.hub.showDashboard()} aria-label="Open dashboard" title="Open dashboard">
                <IconDashboard />
              </button>
              <button className="icon-btn island-btn no-drag" onClick={(e) => { e.stopPropagation(); setMode('collapsed'); }} aria-label="Collapse" title="Collapse (Esc)">
                <IconCollapse />
              </button>
            </>
          ) : (
            <button className="icon-btn island-btn no-drag" onClick={(e) => { e.stopPropagation(); setMode('expanded'); }} aria-label="Expand" title="Expand">
              <IconExpand />
            </button>
          )}
        </header>
        {expanded && (
          <div className="island-body no-drag">
            <Messages limit={8} compact empty={<p className="muted small pad">Ask me anything. I can use your connected applications.</p>} />
            {running.length > 0 && (
              <ul className="live-tools" aria-label="Running tools">
                {running.map((a) => (
                  <li key={a.id} className="live-tool">
                    {a.status === 'running' ? <Spinner /> : <span className="dot dot-warn pulse" aria-hidden="true" />}
                    <span className="mono">{a.server} › {a.tool}</span>
                    <span className="muted small">{a.status === 'running' ? 'running' : 'needs approval'}</span>
                  </li>
                ))}
              </ul>
            )}
            {error && <p className="form-error" role="alert">{error.text}</p>}
            {approval && <ApprovalCard approval={approval} queued={pendingApprovals.length - 1} compact />}
            <Composer compact />
          </div>
        )}
      </div>
    </div>
  );
}
