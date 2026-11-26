import { Menu } from '@base-ui/react/menu';
import NumberFlow from '@number-flow/react';
import clsx from 'clsx';
import { Ellipsis, Keyboard, ListChecks, MessageSquare, PanelLeftClose, Pencil, Route, Search, SquarePen, Trash2, Wrench, Zap } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';
import type { SessionMeta } from '../../../shared/api';
import { statusDot } from '../lib/apps';
import { useNav, type Page } from '../lib/nav';
import { groupSessions, shortAgo } from '../lib/sessions';
import { useHub, type HubStore } from '../store/useHub';
import { Kbd, Tip } from './ui';

function NavItem({ page, icon, label, count, wait, keys }: { page: Page; icon: React.ReactNode; label: string; count?: number; wait?: boolean; keys: string }) {
  const nav = useNav();
  return (
    <Tip label={<><span>{label}</span> <Kbd>{keys}</Kbd></>}>
      <button className="nav-item" aria-current={nav.page === page ? 'page' : undefined} aria-keyshortcuts={keys.replace(' ', '+')} onClick={() => nav.go(page)}>
        {icon}
        {label}
        {count !== undefined && (
          <span className={clsx('nav-count', wait && 'nav-count-wait')}>
            <NumberFlow value={count} />
          </span>
        )}
      </button>
    </Tip>
  );
}

// ---------- conversations ----------

const shorten = (t: string) => (t.length > 40 ? `${t.slice(0, 40)}…` : t);

/** Deletes a conversation at once and offers Undo, instead of asking first. */
async function deleteSession(h: HubStore, s: SessionMeta) {
  const ok = await h.run(window.hub.deleteSession(s.id));
  if (ok === undefined) return;
  toast(`Deleted “${shorten(s.title)}”`, {
    duration: 6000,
    action: { label: 'Undo', onClick: () => void h.run(window.hub.restoreSession(s.id)).then((r) => r !== undefined && h.notify('Conversation restored')) },
  });
}

function SessionRow({ s, active, locked, renameReq }: { s: SessionMeta; active: boolean; locked: boolean; renameReq: number }) {
  const h = useHub();
  const nav = useNav();
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(s.title);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renameReq) setRenaming(true);
  }, [renameReq]);

  useEffect(() => {
    if (!renaming) return;
    setTitle(s.title);
    requestAnimationFrame(() => input.current?.select());
  }, [renaming, s.title]);

  const open = async () => {
    if (active) return nav.go('assistant');
    if (locked) return h.notify('Stop the current run to switch conversations');
    const ok = await h.run(window.hub.switchSession(s.id));
    if (ok !== undefined) nav.go('assistant');
  };

  const commit = async () => {
    setRenaming(false);
    const t = title.trim();
    if (t && t !== s.title) await h.run(window.hub.renameSession(s.id, t));
  };

  if (renaming) {
    return (
      <li className="session-row session-row-edit">
        <input
          ref={input}
          className="input session-input"
          value={title}
          maxLength={80}
          aria-label="Conversation name"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commit();
            if (e.key === 'Escape') {
              e.stopPropagation();
              setRenaming(false);
            }
          }}
        />
      </li>
    );
  }

  return (
    <li className={clsx('session-row', active && 'session-row-active')}>
      <button
        className="session-main"
        aria-current={active ? 'true' : undefined}
        aria-disabled={locked && !active ? true : undefined}
        title={locked && !active ? 'Stop the current run to switch conversations' : s.title}
        data-session={s.id}
        onClick={() => void open()}
      >
        <span className="session-title ellipsis">{s.title}</span>
        <span className="session-time">{shortAgo(s.updatedAt)}</span>
      </button>
      <Menu.Root>
        <Menu.Trigger className="btn icon-btn session-menu" aria-label={`Actions for ${s.title}`}>
          <Ellipsis />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner sideOffset={4} align="start" side="right">
            <Menu.Popup className="popup">
              <Menu.Item className="menu-item" onClick={() => setRenaming(true)}>
                <Pencil /> <span className="grow">Rename</span> <Kbd>F2</Kbd>
              </Menu.Item>
              <Menu.Item className="menu-item menu-item-danger" disabled={locked && active} onClick={() => void deleteSession(h, s)}>
                <Trash2 /> <span className="grow">Delete</span> <Kbd>Del</Kbd>
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </li>
  );
}

function Conversations() {
  const h = useHub();
  const { sessions, activeSessionId, working, messages } = h;
  const groups = useMemo(() => groupSessions(sessions), [sessions]);
  const list = useRef<HTMLDivElement>(null);
  const [rename, setRename] = useState<{ id: string; n: number }>();

  // arrows move between rows, F2 renames, Delete deletes
  const onKeyDown = (e: KeyboardEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-session]');
    if (!el) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[data-session]') ?? [])];
    const i = rows.indexOf(el);
    const s = sessions.find((x) => x.id === el.dataset.session);
    if (e.key === 'ArrowDown') rows[Math.min(rows.length - 1, i + 1)]?.focus();
    else if (e.key === 'ArrowUp') rows[Math.max(0, i - 1)]?.focus();
    else if (e.key === 'F2' && s) setRename((r) => ({ id: s.id, n: (r?.n ?? 0) + 1 }));
    else if (e.key === 'Delete' && s && !(working && s.id === activeSessionId)) void deleteSession(h, s);
    else return;
    e.preventDefault();
  };

  if (sessions.length === 0) {
    return (
      <div className="sessions sessions-empty">
        <p className="apps-tip">{messages.length ? 'This conversation is saved here after its first message' : 'Your conversations are listed here'}</p>
      </div>
    );
  }
  return (
    <div className="sessions" ref={list} onKeyDown={onKeyDown}>
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h2 className="section-label session-group">{g.label}</h2>
          <ul>
            {g.items.map((s) => (
              <SessionRow key={s.id} s={s} active={s.id === activeSessionId} locked={working} renameReq={rename?.id === s.id ? rename.n : 0} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

// ---------- application status ----------

function AppStatus() {
  const { servers } = useHub();
  const nav = useNav();
  const enabled = servers.filter((s) => s.enabled);
  const connected = enabled.filter((s) => s.status === 'connected').length;
  const failed = enabled.filter((s) => s.status === 'error').length;
  const connecting = enabled.some((s) => s.status === 'connecting');
  const text = failed ? `${failed} ${failed === 1 ? 'application' : 'applications'} failed` : connecting ? 'Connecting' : `${connected} of ${enabled.length} connected`;
  return (
    <Tip label={servers.map((s) => `${s.name}: ${s.enabled ? s.status : 'disabled'}`).join(' · ') || 'No applications yet'}>
      <button className={clsx('status-btn', failed > 0 && 'status-btn-bad')} onClick={() => nav.go('tools')} aria-label={`Applications: ${text}. Open Tools`}>
        <span className="status-dots" aria-hidden="true">
          {servers.map((s) => (
            <span key={s.id} className={clsx('dot', statusDot(s))} />
          ))}
        </span>
        <span className="ellipsis">{servers.length ? text : 'Add an application'}</span>
      </button>
    </Tip>
  );
}

// ---------- sidebar ----------

export function Sidebar() {
  const { actions, pendingApprovals, yolo, toggleYolo, working, messages, servers } = useHub();
  const nav = useNav();
  const toolCount = servers.reduce((n, s) => n + s.tools.length, 0);
  const canStartNew = !working && messages.length > 0;

  return (
    <nav className="sidebar" aria-label="Main" inert={!nav.sidebarOpen || undefined}>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Route />
        </span>
        <span className="brand-name">MCP Hub</span>
        {yolo && (
          <Tip label="YOLO mode is on: nothing waits for approval. Click to turn it off">
            <button className="yolo-badge" aria-label="YOLO mode is on. Turn off" onClick={() => void toggleYolo()}>
              <Zap /> YOLO
            </button>
          </Tip>
        )}
        <span className="grow" />
        <Tip label={<>Hide sidebar <Kbd>Ctrl B</Kbd></>}>
          <button className="btn icon-btn" aria-label="Hide sidebar" aria-keyshortcuts="Control+B" onClick={nav.toggleSidebar}>
            <PanelLeftClose />
          </button>
        </Tip>
      </div>

      <button className="new-chat" disabled={!canStartNew} onClick={() => void window.hub.newConversation().then(() => nav.go('assistant'))}>
        <SquarePen /> <span className="grow">New conversation</span> <Kbd>Ctrl N</Kbd>
      </button>

      <div className="nav">
        <NavItem page="assistant" icon={<MessageSquare />} label="Assistant" count={pendingApprovals.length || undefined} wait keys="Ctrl 1" />
        <NavItem page="activity" icon={<ListChecks />} label="Activity" count={actions.length} keys="Ctrl 2" />
        <NavItem page="tools" icon={<Wrench />} label="Tools" count={toolCount} keys="Ctrl 3" />
      </div>

      <Conversations />

      <div className="side-foot">
        <AppStatus />
        <Tip label={<>Search and commands <Kbd>Ctrl K</Kbd></>}>
          <button className="btn icon-btn" aria-label="Search and commands" onClick={nav.openCommandMenu}>
            <Search />
          </button>
        </Tip>
        <Tip label={<>Keyboard shortcuts <Kbd>?</Kbd></>}>
          <button className="btn icon-btn" aria-label="Keyboard shortcuts" onClick={nav.openShortcuts}>
            <Keyboard />
          </button>
        </Tip>
      </div>
    </nav>
  );
}
