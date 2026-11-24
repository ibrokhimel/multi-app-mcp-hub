import { useEffect, useRef, type ReactNode } from 'react';
import type { ActionRecord, ChatMessage } from '../../../shared/api';
import { useHub } from '../store/useHub';
import { StatusIcon, statusLabel } from './Icons';
import { Markdown } from './Markdown';

function ActionChips({ ids, actions, onFocus }: { ids: string[]; actions: Map<string, ActionRecord>; onFocus?: (id: string) => void }) {
  return (
    <div className="chips" aria-label="Tools used">
      {ids.map((id) => {
        const a = actions.get(id);
        if (!a) return null;
        return (
          <button key={id} className={`chip chip-${a.status} no-drag`} onClick={() => onFocus?.(id)} disabled={!onFocus} title={`${a.server} › ${a.tool}: ${statusLabel(a.status)}`} aria-label={`${a.tool} on ${a.server}: ${statusLabel(a.status)}`}>
            <StatusIcon status={a.status} />
            <span className="mono">{a.tool}</span>
          </button>
        );
      })}
    </div>
  );
}

function Message({ m, actions, onFocusAction, compact }: { m: ChatMessage; actions: Map<string, ActionRecord>; onFocusAction?: (id: string) => void; compact?: boolean }) {
  if (m.role === 'system') {
    return (
      <div className={`notice notice-${m.level ?? 'info'}`} role={m.level === 'error' ? 'alert' : 'note'}>
        {m.text}
      </div>
    );
  }
  if (m.role === 'user') {
    return (
      <div className="msg msg-user">
        <div className="bubble">{m.text}</div>
      </div>
    );
  }
  return (
    <div className={`msg msg-assistant${compact ? ' msg-compact' : ''}`}>
      <div className="bubble">
        {m.text ? <Markdown text={m.text} /> : m.partial ? null : <span className="muted">(no text)</span>}
        {m.partial && <span className="caret" aria-hidden="true" />}
      </div>
      {m.actionIds && m.actionIds.length > 0 && <ActionChips ids={m.actionIds} actions={actions} onFocus={onFocusAction} />}
    </div>
  );
}

export function Messages({ limit, compact, onFocusAction, empty }: { limit?: number; compact?: boolean; onFocusAction?: (id: string) => void; empty?: ReactNode }) {
  const { messages, actions } = useHub();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const actionMap = new Map(actions.map((a) => [a.id, a]));
  const shown = limit ? messages.slice(-limit) : messages;
  const last = shown[shown.length - 1];

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown.length, last?.text, last?.actionIds?.length]);

  return (
    <div
      ref={scroller}
      className="messages"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }}
      role="log"
      aria-label="Conversation"
    >
      {shown.length === 0 ? empty : shown.map((m) => <Message key={m.id} m={m} actions={actionMap} onFocusAction={onFocusAction} compact={compact} />)}
    </div>
  );
}
