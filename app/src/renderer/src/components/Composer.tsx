import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useHub } from '../store/useHub';
import { IconSend, IconStop } from './Icons';

/** Enter sends, Shift+Enter adds a line, Esc stops a running assistant (when `escStops`). */
export function Composer({ compact, escStops }: { compact?: boolean; escStops?: boolean }) {
  const { busy, run } = useHub();
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, compact ? 96 : 160)}px`;
  }, [text, compact]);

  useEffect(() => {
    if (!escStops || !busy) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) void run(window.hub.cancel());
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [escStops, busy, run]);

  const send = async () => {
    const prompt = text.trim();
    if (!prompt || busy) return;
    setText('');
    const ok = await run(window.hub.send(prompt).then((r) => (r.ok ? { ok: true as const, data: true } : r)));
    if (!ok) setText(prompt);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <form className={`composer${compact ? ' composer-compact' : ''}`} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <textarea
        ref={ref}
        className="no-drag"
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={busy ? 'Working… press Esc or Stop to cancel' : 'Ask the assistant to use your applications…'}
        aria-label="Message to the assistant"
        disabled={busy}
      />
      {busy ? (
        <button type="button" className="btn btn-danger-solid no-drag" onClick={() => void run(window.hub.cancel())} aria-label="Stop the assistant">
          <IconStop /> Stop
        </button>
      ) : (
        <button type="submit" className="btn btn-primary no-drag" disabled={!text.trim()} aria-label="Send message">
          <IconSend /> Send
        </button>
      )}
    </form>
  );
}
