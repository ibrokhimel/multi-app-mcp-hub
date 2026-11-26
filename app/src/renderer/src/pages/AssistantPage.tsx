import NumberFlow from '@number-flow/react';
import clsx from 'clsx';
import { ArrowDown, ArrowRight, ArrowUp, Brain, Check, ChevronRight, FilePenLine, ListPlus, Pencil, Plus, RotateCcw, ShieldCheck, Square, X, Zap } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ActionRecord, ChatMessage, PendingApproval, Result, ServerStatus } from '../../../shared/api';
import { Markdown } from '../components/Markdown';
import { ThinkingState, type TraceNode } from '@/components/ui/ai-thinking-and-tool-calls';
import { RightToggle, SidebarToggle } from '../components/PanelToggles';
import { EffortPicker } from '../components/EffortPicker';
import { ModelPicker } from '../components/ModelPicker';
import { AppTag, CopyButton, Kbd, Tip } from '../components/ui';
import { decisionLabel, durationMs, formatSeconds, KIND_LABEL, toolKind } from '../lib/apps';
import { EXAMPLES } from '../lib/examples';
import { prettyJson } from '../lib/format';
import { isEditable, overlayOpen, plainKey, prefersReducedMotion } from '../lib/keys';
import { useNav, type Outgoing } from '../lib/nav';
import { SPRING_POP, fly, springIn } from '../lib/spring';
import { load, save } from '../lib/persist';
import { useHub, type HubStore } from '../store/useHub';

const focusComposer = () => document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus({ preventScroll: true });

// ---------- state line ----------

function stateText(h: HubStore, servers: ServerStatus[]): { text: string; dot: string } {
  const enabled = servers.filter((s) => s.enabled).length;
  const connected = servers.filter((s) => s.status === 'connected').length;
  switch (h.state) {
    case 'thinking':
      return { text: 'Thinking', dot: 'dot-busy' };
    case 'acting':
      return { text: h.stateDetail ? `Running ${h.stateDetail}` : 'Running a tool', dot: 'dot-busy' };
    case 'awaiting_approval':
      return { text: 'Waiting for your approval', dot: 'dot-wait' };
    case 'error':
      return { text: h.stateDetail ? `Stopped: ${h.stateDetail}` : 'Stopped with an error', dot: 'dot-bad' };
    default:
      return h.working
        ? { text: 'Working', dot: 'dot-busy' }
        : { text: `Ready · ${connected} of ${enabled} ${enabled === 1 ? 'application' : 'applications'} connected`, dot: connected ? 'dot-ok' : 'dot-off' };
  }
}

// ---------- messages ----------

/** Real tool calls of one answer → nodes for the shadcn-style trace component. */
function toNodes(used: ActionRecord[], serverName: (id: string) => string): TraceNode[] {
  return used.map((a) => {
    const ms = durationMs(a);
    const failed = a.status === 'failed' || a.status === 'denied' || a.approval === 'denied';
    const result = (a.error ?? a.resultPreview ?? '').split('\n').slice(0, 12);
    return {
      id: a.id,
      type: 'tool',
      toolName: a.tool,
      primary: a.tool,
      secondary: serverName(a.server),
      icon: <AppTag id={a.server} size="sm" />,
      status: a.status === 'running' || a.status === 'pending_approval' ? 'running' : failed ? 'failed' : 'completed',
      args: a.args,
      details: [
        { text: `${decisionLabel(a)}${a.edited ? ', arguments edited' : ''}${ms !== undefined ? ` · ${formatSeconds(ms)}` : ''}`, tone: 'muted' as const },
        ...result.filter((l) => l.trim()).map((text) => ({ text, tone: (a.error ? 'error' : 'ctx') as 'error' | 'ctx' })),
      ],
    };
  });
}

function traceLabel(used: ActionRecord[], live: boolean, serverName: (id: string) => string): string {
  const route: string[] = [];
  for (const a of used) if (route.at(-1) !== a.server) route.push(a.server);
  const apps = [...new Set(route)].map(serverName).join(' → ');
  const failed = used.filter((a) => a.status === 'failed').length;
  const denied = used.filter((a) => a.status === 'denied' || a.approval === 'denied').length;
  const parts = [`${live ? 'Running' : 'Used'} ${used.length} ${used.length === 1 ? 'tool' : 'tools'} in ${apps}`];
  if (failed) parts.push(`${failed} failed`);
  if (denied) parts.push(`${denied} denied`);
  return parts.join(' · ');
}

/** One line per decision the user made, so the conversation keeps a record after the work order closes. */
function Receipts({ used }: { used: ActionRecord[] }) {
  const nav = useNav();
  const decided = used.filter((a) => a.approval === 'user' || a.approval === 'denied' || a.approval === 'yolo');
  if (!decided.length) return null;
  return (
    <ul className="receipts" aria-label="Your decisions">
      {decided.map((a) => {
        const ms = durationMs(a);
        const denied = a.approval === 'denied';
        const label = denied
          ? a.denyReason
            ? `Denied by you: “${a.denyReason}”`
            : 'Denied by you'
          : a.approval === 'yolo'
            ? 'Ran without asking (YOLO)'
            : a.edited
            ? 'Allowed by you, arguments edited'
            : 'Allowed by you';
        return (
          <li key={a.id}>
            <button className={clsx('receipt', denied && 'receipt-denied')} onClick={() => nav.showAction(a.id)}>
              {denied ? <X /> : <Check />}
              <AppTag id={a.server} size="sm" />
              <span className="mono">{a.tool}</span>
              <span className="ellipsis grow">{label}</span>
              {!denied && ms !== undefined && <span className="mono t3">{formatSeconds(ms)}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Flies the bubble up from where the text was typed: sideways first, then up, on springs.
 * The bubble is already laid out in its final place; a clone in a fixed layer travels there
 * (the conversation would clip it near the composer), and the real bubble is revealed when it lands.
 */
function useFlight(ref: React.RefObject<HTMLDivElement | null>, from: { x: number; y: number } | undefined) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !from) return;
    // sending means "show me the end": settle the scroll first, then measure the final place
    const scroller = el.closest<HTMLElement>('.conversation');
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    if (prefersReducedMotion()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 100, easing: 'ease-out' });
      return;
    }
    const r = el.getBoundingClientRect();
    // the bubble's text starts 14px in and 10px down
    const start = { x: from.x - 14, y: from.y - 10 };
    if (Math.abs(start.x - r.left) + Math.abs(start.y - r.top) < 6) return;

    const clone = el.cloneNode(true) as HTMLDivElement;
    Object.assign(clone.style, { position: 'fixed', left: '0', top: '0', width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '60', pointerEvents: 'none', maxWidth: 'none', transform: `translate(${start.x}px, ${start.y}px)` });
    clone.setAttribute('aria-hidden', 'true');
    clone.dataset.flight = '';
    document.body.appendChild(clone);
    el.style.visibility = 'hidden';
    const cancel = fly(clone, start, () => el.getBoundingClientRect(), () => {
      clone.remove();
      el.style.visibility = '';
    }, { background: getComputedStyle(el).backgroundColor });
    return cancel;
    // runs once, when the bubble first appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

function UserTurn({ m, last, fly }: { m: ChatMessage; last: boolean; fly?: { x: number; y: number } }) {
  const { working, run } = useHub();
  const nav = useNav();
  const bubble = useRef<HTMLDivElement>(null);
  useFlight(bubble, fly);
  return (
    <div className="turn-user-wrap">
      <div className="turn-user" ref={bubble}>{m.text}</div>
      {last && !working && (
        <div className="turn-actions">
          <button className="btn btn-ghost btn-sm" onClick={() => nav.prefill(m.text)}>
            <Pencil /> Edit
          </button>
          <button className="btn btn-ghost btn-sm" onClick={() => void run(window.hub.send(m.text))}>
            <RotateCcw /> Retry
          </button>
        </div>
      )}
    </div>
  );
}

/** The model's reasoning summary. Open and streaming while it thinks, folded to "Thought for 4s" after. */
function Reasoning({ text, ms, live }: { text: string; ms?: number; live: boolean }) {
  const [open, setOpen] = useState(live);
  const touched = useRef(false);
  const body = useRef<HTMLDivElement>(null);

  // follows the live state until the user opens or closes it themselves
  useEffect(() => {
    if (!touched.current) setOpen(live);
  }, [live]);
  // while streaming, the newest lines stay in view
  useEffect(() => {
    if (live && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [text, live]);

  return (
    <div className={clsx('reasoning', live && 'reasoning-live')}>
      <button
        className="reasoning-head"
        aria-expanded={open}
        onClick={() => {
          touched.current = true;
          setOpen((o) => !o);
        }}
      >
        <ChevronRight className="reasoning-chev" />
        {live ? <span className="spinner" /> : <Brain className="reasoning-icon" />}
        <span>{live ? 'Thinking' : ms !== undefined && ms >= 1000 ? `Thought for ${formatSeconds(ms)}` : 'Reasoning'}</span>
      </button>
      <div className="reasoning-wrap" data-open={open || undefined}>
        <div className="reasoning-clip">
          <div ref={body} className={clsx('reasoning-body', live && 'reasoning-body-live')}>
            {text}
          </div>
        </div>
      </div>
    </div>
  );
}

/** What the assistant is doing right now, at the end of the thread. Appears the moment a message is sent. */
function LiveStatus({ label, since }: { label: string; since: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const seconds = useElapsed(true, since);
  useLayoutEffect(() => {
    if (ref.current) springIn(ref.current, { y: 10, opacity: 0 }, { y: SPRING_POP });
  }, []);
  return (
    <div className="live-status" ref={ref}>
      <span className="spinner" />
      <span className="live-label" key={label}>{label}</span>
      <span className="live-time">
        <NumberFlow value={seconds} format={{ style: 'unit', unit: 'second', unitDisplay: 'narrow' }} />
      </span>
    </div>
  );
}

function Turn({ m, actions, live, last, fly }: { m: ChatMessage; actions: Map<string, ActionRecord>; live: boolean; last: boolean; fly?: { x: number; y: number } }) {
  const { servers, working, state } = useHub();
  const nav = useNav();
  if (m.role === 'system') return <div className={clsx('notice', m.level === 'error' && 'notice-error')} role={m.level === 'error' ? 'alert' : 'note'}>{m.text}</div>;
  if (m.role === 'user') return <UserTurn m={m} last={last} fly={fly} />;
  const used = (m.actionIds ?? []).map((id) => actions.get(id)).filter((a): a is ActionRecord => !!a);
  const serverName = (id: string) => servers.find((s) => s.id === id)?.name ?? id;
  const failed = used.filter((a) => a.status === 'failed');
  return (
    <div className="turn-assistant">
      {m.thinking && <Reasoning text={m.thinking} ms={m.thinkingMs} live={live && state === 'thinking' && !m.text} />}
      {used.length > 0 && (
        <div className="tw">
          {/* remount when the run settles so the group folds away, as the component intends */}
          <ThinkingState
            key={live ? 'live' : 'settled'}
            nodes={toNodes(used, serverName)}
            autoPlay={false}
            defaultExpanded={live}
            workingLabel={traceLabel(used, live, serverName)}
            aria-label="Tools used"
          />
        </div>
      )}
      <Receipts used={used} />
      {m.text ? <Markdown text={m.text} /> : !m.partial && used.length === 0 ? <span className="t3">(no text)</span> : null}
      {m.partial && m.text && <span className="caret" aria-hidden="true" />}
      {!m.partial && (m.text || failed.length > 0) && (
        <div className="turn-actions turn-actions-start">
          {m.text && <CopyButton text={m.text} label="Copy answer" showLabel />}
          {last && !working && failed.length > 0 && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => nav.prefill(`The ${failed.map((a) => `${a.server} ${a.tool}`).join(', ')} step failed. Try again, or find another way to do it.`)}
            >
              <RotateCcw /> Ask Claude to try again
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ---------- approval work order ----------

function ArgRows({ args }: { args: unknown }) {
  const [all, setAll] = useState(false);
  if (!args || typeof args !== 'object' || Array.isArray(args)) return <pre className="args">{prettyJson(args)}</pre>;
  const entries = Object.entries(args as Record<string, unknown>);
  const shown = all ? entries : entries.slice(0, 6);
  const show = (v: unknown) => {
    const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v, null, all ? 2 : 0);
    return !all && s && s.length > 160 ? `${s.slice(0, 160)}…` : s;
  };
  return (
    <div className="args">
      {shown.map(([k, v]) => (
        <div key={k} className="args-row">
          <span>{k}</span>
          <span>{show(v)}</span>
        </div>
      ))}
      {(entries.length > 6 || JSON.stringify(args).length > 400) && (
        <button className="btn btn-ghost" style={{ height: 24, padding: '0 6px', marginTop: 6 }} onClick={() => setAll((x) => !x)}>
          {all ? 'Show less' : 'Show all arguments'}
        </button>
      )}
      {entries.length === 0 && <span>No arguments</span>}
    </div>
  );
}

type OrderMode = 'idle' | 'edit' | 'deny';

function WorkOrder({ p, queued, leaving }: { p: PendingApproval; queued: number; leaving: boolean }) {
  const { run, servers } = useHub();
  const [sending, setSending] = useState(false);
  const [mode, setMode] = useState<OrderMode>('idle');
  const [edited, setEdited] = useState(() => prettyJson(p.args));
  const [editError, setEditError] = useState<string>();
  const [reason, setReason] = useState('');
  const allowRef = useRef<HTMLButtonElement>(null);
  const server = servers.find((s) => s.id === p.server);
  const tool = server?.tools.find((t) => t.name === p.tool);
  const kind = toolKind(tool);
  const editable = !!p.args && typeof p.args === 'object' && !Array.isArray(p.args);

  useEffect(() => allowRef.current?.focus({ preventScroll: true }), [p.id]);

  /** undefined = use Claude's arguments, null = the edit is invalid (error shown) */
  const editedInput = (): Record<string, unknown> | undefined | null => {
    if (mode !== 'edit') return undefined;
    try {
      const v = JSON.parse(edited) as unknown;
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        setEditError('Arguments must be a JSON object');
        return null;
      }
      return v as Record<string, unknown>;
    } catch (e) {
      setEditError(`Invalid JSON: ${(e as Error).message}`);
      return null;
    }
  };

  const decide = async (call: () => Promise<Result<boolean>>) => {
    setSending(true);
    await run(call());
    setSending(false);
    focusComposer();
  };
  const allow = (remember: boolean) => {
    const input = editedInput();
    if (input === null) return;
    void decide(() => window.hub.approve(p.id, remember, input));
  };
  const deny = () => void decide(() => window.hub.deny(p.id, reason.trim() || undefined));

  // keys work while the card is on screen, unless the user is typing somewhere
  const keys = useRef({ allow, mode, editable, busy: sending || leaving });
  keys.current = { allow, mode, editable, busy: sending || leaving };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const k = keys.current;
      if (k.busy || overlayOpen() || isEditable(e.target)) return;
      if (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        k.allow(true);
      } else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !(e.target instanceof HTMLButtonElement)) {
        // on a focused button Enter keeps its own meaning
        e.preventDefault();
        k.allow(false);
      } else if (plainKey(e) && e.key.toLowerCase() === 'e' && k.editable && k.mode !== 'edit') {
        e.preventDefault();
        setMode('edit');
      } else if (plainKey(e) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setMode('deny');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const cancelMode = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    // Esc here closes the editor or the reason field; it must not stop the run
    e.preventDefault();
    e.nativeEvent.stopPropagation();
    setMode('idle');
    setEditError(undefined);
    allowRef.current?.focus({ preventScroll: true });
  };

  return (
    <section
      className={clsx('order', leaving && 'order-leaving')}
      role="alertdialog"
      aria-labelledby={`order-${p.id}`}
      aria-describedby={`why-${p.id}`}
      aria-hidden={leaving || undefined}
    >
      <div className="order-head">
        <FilePenLine />
        Approval needed
        <span className="grow" />
        {queued > 0 && <span className="small">{queued} more waiting</span>}
      </div>
      <div className="order-body">
        <div className="order-title" id={`order-${p.id}`}>
          <AppTag id={p.server} accent />
          {server?.name ?? p.server} wants to run {p.tool}
        </div>
        <dl className="order-field">
          <dt>Tool</dt>
          <dd className="mono">{p.server}.{p.tool}</dd>
        </dl>
        <dl className="order-field">
          <dt>Kind</dt>
          <dd className={clsx(kind === 'delete' && 'bad')}>{KIND_LABEL[kind]}{tool?.readOnlySource === 'heuristic' ? ', guessed from the name' : ''}</dd>
        </dl>
        <dl className="order-field">
          <dt>Why</dt>
          <dd id={`why-${p.id}`}>{p.reason}</dd>
        </dl>
        {mode === 'edit' ? (
          <div className="order-edit">
            <textarea
              className="textarea mono"
              rows={Math.min(14, Math.max(4, edited.split('\n').length))}
              value={edited}
              autoFocus
              spellCheck={false}
              aria-label="Arguments as JSON"
              aria-invalid={!!editError}
              onChange={(e) => {
                setEdited(e.target.value);
                setEditError(undefined);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  allow(false);
                } else cancelMode(e);
              }}
            />
            {editError ? (
              <p className="form-error" role="alert">{editError}</p>
            ) : (
              <p className="small t3">
                <Kbd>Ctrl Enter</Kbd> allow with these arguments <span className="sep" /> <Kbd>Esc</Kbd> back to Claude's arguments
              </p>
            )}
          </div>
        ) : (
          <ArgRows args={p.args} />
        )}
      </div>
      <div className="order-foot">
        <button ref={allowRef} className="btn btn-accent" disabled={sending || leaving} onClick={() => allow(false)}>
          <Check /> {mode === 'edit' ? 'Allow edited' : 'Allow'}
        </button>
        <button className="btn btn-secondary" disabled={sending || leaving} onClick={() => allow(true)}>
          Allow {p.tool} for this conversation
        </button>
        <span className="grow" />
        {editable && mode !== 'edit' && (
          <button className="btn btn-ghost" disabled={sending || leaving} onClick={() => setMode('edit')}>
            <Pencil /> Edit arguments
          </button>
        )}
        {mode !== 'deny' && (
          <button className="btn btn-ghost btn-danger" disabled={sending || leaving} onClick={() => setMode('deny')}>
            <X /> Deny
          </button>
        )}
      </div>
      <div className="order-deny" data-open={mode === 'deny' || undefined}>
        {mode === 'deny' && (
          <form
            className="order-deny-inner"
            onSubmit={(e) => {
              e.preventDefault();
              deny();
            }}
          >
            <input
              className="input"
              autoFocus
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={cancelMode}
              placeholder="Tell Claude why, or what to do instead (optional)"
              aria-label="Reason for denying"
            />
            <button type="submit" className="btn btn-danger-solid" disabled={sending || leaving}>
              Deny
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setMode('idle');
                allowRef.current?.focus({ preventScroll: true });
              }}
            >
              Cancel
            </button>
          </form>
        )}
      </div>
      <div className="order-keys" aria-hidden="true">
        <Kbd>Enter</Kbd> allow <span className="sep" /> <Kbd>Shift Enter</Kbd> for this conversation
        {editable && (
          <>
            <span className="sep" /> <Kbd>E</Kbd> edit
          </>
        )}
        <span className="sep" /> <Kbd>D</Kbd> deny
      </div>
    </section>
  );
}

/** Keeps the last value on screen for `ms` after it goes away, so it can animate out. */
function useLinger<T>(value: T | undefined, ms: number): [T | undefined, boolean] {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (value !== undefined) {
      setShown(value);
      return;
    }
    const t = setTimeout(() => setShown(undefined), prefersReducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return [value ?? shown, value === undefined && shown !== undefined];
}

// ---------- composer ----------

const MAX_HISTORY = 50;

function YoloButton() {
  const { yolo, toggleYolo } = useHub();
  return (
    <Tip label={yolo ? 'YOLO mode is on: nothing waits for approval. Click to turn it off' : 'YOLO mode: run every tool without asking. Click to turn on'}>
      <button
        type="button"
        className={clsx('model-btn yolo-btn', yolo && 'yolo-on')}
        aria-pressed={!!yolo}
        aria-label={yolo ? 'YOLO mode is on. Turn off' : 'Turn on YOLO mode'}
        onClick={() => void toggleYolo()}
      >
        <Zap />
        <span className="model-btn-text">YOLO</span>
      </button>
    </Tip>
  );
}

function Composer() {
  const { working, run } = useHub();
  const nav = useNav();
  const [text, setText] = useState(() => load<string>('draft', ''));
  const ref = useRef<HTMLTextAreaElement>(null);
  /** i = -1: editing the draft; otherwise the index into the history list */
  const hist = useRef({ list: load<string[]>('history', []), i: -1, stash: '' });

  useEffect(() => {
    const t = setTimeout(() => save('draft', text || undefined), 300);
    return () => clearTimeout(t);
  }, [text]);

  useEffect(() => {
    if (!nav.draft.n) return;
    const { text: t, append } = nav.draft;
    setText((cur) => (append && cur.trim() ? `${cur.replace(/\s+$/, '')}\n${t}` : t));
    hist.current.i = -1;
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, [nav.draft]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  useEffect(() => focusComposer(), []);

  useEffect(() => {
    if (!working) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !overlayOpen()) void run(window.hub.cancel());
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [working, run]);

  const remember = (prompt: string) => {
    const list = [prompt, ...hist.current.list.filter((x) => x !== prompt)].slice(0, MAX_HISTORY);
    hist.current = { list, i: -1, stash: '' };
    save('history', list);
  };

  const send = async () => {
    const prompt = text.trim();
    if (!prompt) return;
    remember(prompt);
    // where the text is right now, so the chat can fly the new bubble up from it
    const box = ref.current?.getBoundingClientRect();
    setText('');
    if (working) {
      nav.setQueued(prompt);
      return;
    }
    const now = Date.now();
    nav.setOutgoing({ n: now, text: prompt, at: now, from: box ? { x: box.left, y: box.top + 6 } : undefined });
    const r = await window.hub.send(prompt);
    if (!r.ok) {
      nav.setOutgoing(undefined);
      setText(prompt);
      void run(Promise.resolve(r));
    }
  };

  const recall = (dir: 1 | -1) => {
    const h = hist.current;
    const i = Math.max(-1, Math.min(h.list.length - 1, h.i + dir));
    if (i === h.i) return false;
    if (h.i === -1) h.stash = text;
    h.i = i;
    setText(i === -1 ? h.stash : h.list[i]);
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
      return;
    }
    // history only while the text is one line and empty or recalled, so arrows still move the caret in a real draft
    const browsing = !text.includes('\n') && (text === '' || hist.current.i >= 0);
    if (e.key === 'ArrowUp' && browsing && recall(1)) e.preventDefault();
    else if (e.key === 'ArrowDown' && browsing && hist.current.i >= 0 && recall(-1)) e.preventDefault();
  };

  return (
    <div className="composer-wrap">
      <div className="composer-inner">
        {nav.queued && (
          <div className="queued" role="status">
            <ListPlus />
            <span className="queued-label">Queued</span>
            <span className="ellipsis grow" title={nav.queued}>{nav.queued}</span>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setText(nav.queued!);
                nav.setQueued(undefined);
                focusComposer();
              }}
            >
              Edit
            </button>
            <button className="btn icon-btn" aria-label="Remove the queued message" onClick={() => nav.setQueued(undefined)}>
              <X />
            </button>
          </div>
        )}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea
            ref={ref}
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              hist.current.i = -1;
            }}
            onKeyDown={onKeyDown}
            placeholder={working ? 'Type the next request. It is sent when this run ends' : 'Ask the assistant to do something in your apps'}
            aria-label="Message to the assistant"
          />
          <div className="composer-bar">
            <ModelPicker />
            <EffortPicker />
            <YoloButton />
            <span className="grow" />
            <span className="send-slot">
              {working && text.trim() && (
                <button key="queue" type="submit" className="btn btn-secondary pop">
                  <ListPlus /> Queue
                </button>
              )}
              {working ? (
                <button key="stop" type="button" className="btn btn-secondary pop" onClick={() => void run(window.hub.cancel())}>
                  <Square /> Stop
                </button>
              ) : (
                <button key="send" type="submit" className="btn btn-primary send pop" disabled={!text.trim()} aria-label="Send">
                  <ArrowUp />
                </button>
              )}
            </span>
          </div>
        </form>
        <div className="hints" aria-hidden="true">
          {working ? (
            <>
              <Kbd>Enter</Kbd> queue next <span className="sep" /> <Kbd>Esc</Kbd> stop the run
            </>
          ) : (
            <>
              <Kbd>Enter</Kbd> send <span className="sep" /> <Kbd>Shift Enter</Kbd> new line <span className="sep hint-extra" />
              <span className="hint-extra"><Kbd>↑</Kbd> earlier prompts</span> <span className="sep" /> <Kbd>?</Kbd> shortcuts
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- empty state ----------

function Empty() {
  const nav = useNav();
  const { servers, yolo } = useHub();
  const ids = new Set(servers.filter((s) => s.enabled).map((s) => s.id));
  return (
    <div className="empty">
      <div>
        <h1 className="empty-title">Ask Claude to work across your apps</h1>
        <p className="empty-sub">{yolo ? 'YOLO mode is on: every action runs without asking.' : 'Reads run on their own. Anything that writes, deletes or sends waits for you.'} Drop a file anywhere to work with it</p>
      </div>
      <div className="examples">
        {EXAMPLES.filter((e) => e.apps.every((a) => ids.has(a))).map((e) => (
          <button key={e.prompt} className="example" onClick={() => nav.prefill(e.prompt)}>
            <span className="example-apps">{e.apps.map((a) => <AppTag key={a} id={a} size="sm" />)}</span>
            <span className="grow">{e.prompt}</span>
            <ArrowRight />
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- run trace ----------

function useElapsed(running: boolean, since: number | undefined): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  return since ? Math.max(0, Math.floor(((running ? now : Date.now()) - since) / 1000)) : 0;
}

function RunTrace() {
  const { actions, lastRun, working, servers, messages, yolo } = useHub();
  const nav = useNav();
  const steps = useMemo(() => {
    // the run of the newest tool call in THIS conversation (an old conversation shows its own last run)
    const lastId = [...messages].reverse().find((m) => m.actionIds?.length)?.actionIds?.at(-1);
    const latest = lastId ? actions.find((a) => a.id === lastId)?.runId : undefined;
    // a new run that has not called a tool yet: the newest run is still the previous one
    if (!latest || (working && lastRun?.runId === latest)) return [];
    return actions.filter((a) => a.source === 'agent' && a.runId === latest);
  }, [actions, lastRun, working, messages]);

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const finished = !working && lastRun && steps.length > 0 && steps[0].runId === lastRun.runId;
  const seconds = useElapsed(working, lastUser?.createdAt);
  const total = finished ? Math.round(lastRun.durationMs / 1000) : seconds;

  const route: string[] = [];
  for (const s of steps) if (route.at(-1) !== s.server) route.push(s.server);
  const name = (id: string) => servers.find((s) => s.id === id)?.name ?? id;

  return (
    <aside className="side-panel" aria-label="This run">
      <div className="trace-head">
        <span className="page-title" style={{ fontSize: 14 }}>This run</span>
        {(working || finished) && (
          <span className="trace-meta">
            <NumberFlow value={total} format={{ style: 'unit', unit: 'second', unitDisplay: 'narrow' }} />
            {finished && lastRun.costUsd !== undefined && (
              <>
                · <NumberFlow value={lastRun.costUsd} format={{ style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 3 }} />
              </>
            )}
          </span>
        )}
      </div>
      {route.length > 0 && (
        <div className="route" aria-label="Applications used, in order">
          {route.map((id, i) => (
            <span key={`${id}-${i}`} style={{ display: 'contents' }}>
              {i > 0 && <span className="route-line" />}
              <AppTag id={id} accent={i === route.length - 1 && working} />
            </span>
          ))}
          <span className="route-label ellipsis">{[...new Set(route)].map(name).join(' → ')}</span>
        </div>
      )}
      {steps.length === 0 ? (
        <p className="trace-empty">{working ? 'Planning the first step' : 'Each step of the next request shows up here, with the application it ran in and how it was allowed'}</p>
      ) : (
        <ol className="steps">
          {steps.map((a) => {
            const node = a.status === 'pending_approval' ? 'wait' : a.status === 'running' ? 'run' : a.status === 'succeeded' ? 'ok' : 'bad';
            const ms = durationMs(a);
            const meta =
              a.status === 'failed'
                ? (a.error ?? 'Failed').split('\n')[0]
                : a.status === 'denied' || a.approval === 'denied'
                  ? a.denyReason
                    ? `Denied by you: ${a.denyReason}`
                    : 'Denied by you'
                  : `${decisionLabel(a)}${a.edited ? ', edited' : ''}`;
            return (
              <li key={a.id} className="step">
                <span className="step-rail">
                  <span className={`step-node step-node-${node}`} />
                  <span className="step-line" />
                </span>
                <button className="step-body" onClick={() => nav.showAction(a.id)}>
                  <span className="step-top">
                    <AppTag id={a.server} size="sm" accent={node === 'wait'} />
                    <span className="step-tool ellipsis">{a.tool}</span>
                    {node === 'run' ? <span className="spinner" style={{ width: 10, height: 10 }} /> : ms !== undefined && <span className="step-dur">{formatSeconds(ms)}</span>}
                  </span>
                  <span className={clsx('step-meta', node === 'wait' && 'step-meta-wait', node === 'bad' && 'step-meta-bad')} style={{ display: 'block' }}>
                    {meta}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <div className={clsx('policy-note', yolo && 'policy-note-yolo')}>
        <div className="policy-note-row">
          {yolo ? <Zap /> : <ShieldCheck />} {yolo ? 'YOLO mode is on' : 'You stay in control'}
        </div>
        <p>
          {yolo
            ? 'Nothing waits for approval. Every action still shows up in Activity. Press Stop to cancel, or turn YOLO off from the sidebar.'
            : 'Read-only tools run on their own. Anything that writes, deletes or sends waits for you. You can edit its arguments or deny it with a reason. Change this per application in Tools'}
        </p>
      </div>
    </aside>
  );
}

// ---------- page ----------

export function AssistantPage() {
  const hub = useHub();
  const nav = useNav();
  const { messages, actions, pendingApprovals, servers, working, run } = hub;
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [behind, setBehind] = useState(false);
  const actionMap = useMemo(() => new Map(actions.map((a) => [a.id, a])), [actions]);
  const outgoing = nav.outgoing;
  // the stored copy of the message that was just sent (it arrives a moment after Enter)
  const matched = outgoing ? messages.findIndex((m) => m.role === 'user' && m.createdAt >= outgoing.at - 500 && m.text.trim() === outgoing.text) : -1;
  const pendingOut = outgoing && matched < 0 ? outgoing : undefined;
  // a sent message keeps the key it had while it was optimistic, also after `outgoing` is cleared,
  // so it is never remounted (a remount would replay its entrance)
  const outKeys = useRef(new Map<string, string>());
  if (outgoing && matched >= 0) outKeys.current.set(messages[matched].id, `out-${outgoing.n}`);
  const state = stateText(hub, servers);
  const title = (messages.find((m) => m.role === 'user')?.text ?? pendingOut?.text)?.split('\n')[0];
  const last = messages.at(-1);
  const lastAssistantId = [...messages].reverse().find((x) => x.role === 'assistant')?.id;
  const lastUserId = [...messages].reverse().find((x) => x.role === 'user')?.id;
  const [order, leaving] = useLinger(pendingApprovals[0], 180);

  // ---- what the assistant is doing, shown at the end of the thread ----
  const lastMsg = messages.at(-1);
  const streamingText = lastMsg?.role === 'assistant' && !!lastMsg.partial && !!lastMsg.text;
  const reasoningLive = lastMsg?.role === 'assistant' && !!lastMsg.thinking && !lastMsg.text && hub.state === 'thinking';
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const runStart = pendingOut?.at ?? lastUserMsg?.createdAt ?? 0;
  const statusLabel =
    // `outgoing` too: between the stored message arriving and the run starting the row must not blink out and pop in again
    (working || pendingOut || (outgoing && lastMsg?.role === 'user')) && !streamingText && !reasoningLive && hub.state !== 'awaiting_approval' && !order
      ? hub.state === 'acting'
        ? hub.stateDetail ? `Running ${hub.stateDetail}` : 'Running a tool'
        : hub.state === 'thinking' || pendingOut || messages.at(-1)?.role === 'user'
          ? 'Thinking'
          : 'Working'
      : undefined;

  const toBottom = (smooth: boolean) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
    stick.current = true;
    setBehind(false);
  };

  // sending jumps to the end, even from far up
  useEffect(() => {
    if (!outgoing) return;
    stick.current = true;
    setBehind(false);
  }, [outgoing?.n]);

  // once the sent message has landed it is an ordinary message again (a later remount must not fly it again)
  useEffect(() => {
    if (matched < 0 || !outgoing) return;
    const t = setTimeout(() => nav.setOutgoing(undefined), 1500);
    return () => clearTimeout(t);
  }, [matched >= 0, outgoing?.n]);

  // a message the main process never confirmed (it should not happen) must not hang around
  useEffect(() => {
    if (!pendingOut) return;
    const t = setTimeout(() => nav.setOutgoing(undefined), 8000);
    return () => clearTimeout(t);
  }, [pendingOut?.n]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else setBehind(true);
  }, [messages.length, last?.text, last?.actionIds?.length, last?.thinking, pendingApprovals.length, pendingOut?.n, working]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'End' && plainKey(e)) {
        e.preventDefault();
        toBottom(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <div className="main">
        <header className="page-head">
        <SidebarToggle />
          <div className="grow">
            <h1 className="page-title ellipsis" tabIndex={-1}>{title ?? 'New conversation'}</h1>
            <div className="sr-only" role="status" aria-live="polite">{state.text}</div>
          </div>
          {!nav.sidebarOpen && (
            <button className="btn btn-secondary" disabled={working || messages.length === 0} onClick={() => void run(window.hub.newConversation())}>
              <Plus /> New conversation <Kbd>Ctrl N</Kbd>
            </button>
          )}
          <RightToggle />
        </header>
        <div
          ref={scroller}
          className="conversation"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            if (stick.current) setBehind(false);
          }}
        >
          {messages.length === 0 && !pendingOut ? (
            <Empty />
          ) : (
            <div className="conversation-inner" role="log" aria-label="Conversation">
              {/* one array, so the optimistic bubble and its stored copy are the same element (same key, same list):
                  React keeps it mounted and the flight runs once */}
              {[
                ...messages.map((m, i) => (
                  <Turn
                    key={outKeys.current.get(m.id) ?? m.id}
                    m={m}
                    actions={actionMap}
                    live={working && m.id === lastAssistantId}
                    last={m.id === lastAssistantId || m.id === lastUserId}
                    fly={outgoing && i === matched ? outgoing.from : undefined}
                  />
                )),
                pendingOut && (
                  <Turn
                    key={`out-${pendingOut.n}`}
                    m={{ id: 'out', role: 'user', text: pendingOut.text, createdAt: pendingOut.at }}
                    actions={actionMap}
                    live={false}
                    last={false}
                    fly={pendingOut.from}
                  />
                ),
              ]}
              {statusLabel && <LiveStatus key="live" label={statusLabel} since={runStart} />}
              {order && <WorkOrder key={order.id} p={order} queued={Math.max(0, pendingApprovals.length - 1)} leaving={leaving} />}
            </div>
          )}
        </div>
        <div className="jump-anchor">
          {behind && (
            <button className="jump" onClick={() => toBottom(true)}>
              <ArrowDown /> New output <Kbd>End</Kbd>
            </button>
          )}
        </div>
        <Composer />
      </div>
      <RunTrace />
    </>
  );
}
