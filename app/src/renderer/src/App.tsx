import { Tooltip } from '@base-ui/react/tooltip';
import { FileDown } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Toaster } from 'sonner';
import { CommandMenu } from './components/CommandMenu';
import { ServerDialog } from './components/ServerDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { ResizeHandle } from './components/ResizeHandle';
import { Sidebar } from './components/Sidebar';
import { isEditable, overlayOpen, plainKey, prefersReducedMotion } from './lib/keys';
import { clamp, NavContext, PANEL_W, SIDEBAR_W, type Nav, type Page } from './lib/nav';
import { load, save } from './lib/persist';
import { parseServerJson } from './lib/serverJson';
import { ActivityPage } from './pages/ActivityPage';
import { AssistantPage } from './pages/AssistantPage';
import { ToolsPage } from './pages/ToolsPage';
import { HubContext, useHubStore } from './store/useHub';

const PAGES: Page[] = ['assistant', 'activity', 'tools'];

/** Cross-fades the main area (the sidebar stays put); instant when unsupported or under reduced motion. */
function withTransition(update: () => void): void {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (!doc.startViewTransition || prefersReducedMotion() || document.hidden) return update();
  doc.startViewTransition(() => flushSync(update));
}

export function App() {
  const store = useHubStore();
  const { working, messages, run, notify, lastRun } = store;
  const [page, setPage] = useState<Page>(() => {
    const p = load<Page>('page', 'assistant');
    return PAGES.includes(p) ? p : 'assistant';
  });
  const pageRef = useRef(page);
  pageRef.current = page;
  const [selectedAction, setSelectedAction] = useState<Nav['selectedAction']>();
  const [selectedTool, setSelectedTool] = useState<Nav['selectedTool']>();
  const [toolFilter, setToolFilter] = useState<string>();
  const [serverDialog, setServerDialog] = useState<{ open: boolean; editId?: string; json?: string }>({ open: false });
  const [commandOpen, setCommandOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [draft, setDraft] = useState<Nav['draft']>({ text: '', n: 0 });
  const [queued, setQueued] = useState<string>();
  const [outgoing, setOutgoing] = useState<Nav['outgoing']>();
  const [dragging, setDragging] = useState(false);
  // ---- layout: which panels are shown, and how wide ----
  const [sidebarOpen, setSidebarOpen] = useState(() => load<boolean>('layout.sidebar', true));
  /** undefined = the user has not chosen: the right panel follows the window width */
  const [rightPref, setRightPref] = useState<boolean | undefined>(() => load<boolean | undefined>('layout.right', undefined));
  const [sidebarWidth, setSidebarWidthState] = useState(() => clamp(load<number>('layout.sidebarW', SIDEBAR_W.def), SIDEBAR_W.min, SIDEBAR_W.max));
  const [panelWidth, setPanelWidthState] = useState(() => clamp(load<number>('layout.panelW', PANEL_W.def), PANEL_W.min, PANEL_W.max));
  const [wide, setWide] = useState(() => window.innerWidth >= 1180);
  useEffect(() => {
    const onResize = () => setWide(window.innerWidth >= 1180);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const rightOpen = rightPref ?? wide;
  useEffect(() => save('layout.sidebar', sidebarOpen), [sidebarOpen]);
  useEffect(() => save('layout.right', rightPref), [rightPref]);
  useEffect(() => save('layout.sidebarW', sidebarWidth), [sidebarWidth]);
  useEffect(() => save('layout.panelW', panelWidth), [panelWidth]);
  const counter = useRef(0);
  const next = () => ++counter.current;

  const go = useCallback((p: Page) => {
    if (pageRef.current === p) return;
    pageRef.current = p;
    withTransition(() => setPage(p));
  }, []);

  useEffect(() => save('page', page), [page]);

  const nav = useMemo<Nav>(
    () => ({
      page,
      go,
      showAction: (id) => {
        setSelectedAction({ id, n: next() });
        go('activity');
      },
      showTool: (serverId, tool, args) => {
        setToolFilter(undefined);
        setSelectedTool({ serverId, tool, args, n: next() });
        go('tools');
      },
      showServer: (serverId) => {
        setToolFilter(serverId);
        go('tools');
      },
      openServerDialog: (editId, json) => setServerDialog({ open: true, editId, json }),
      openCommandMenu: () => setCommandOpen(true),
      openShortcuts: () => setShortcutsOpen(true),
      prefill: (text) => {
        go('assistant');
        setDraft({ text, n: next() });
      },
      insert: (text) => {
        go('assistant');
        setDraft({ text, n: next(), append: true });
      },
      selectedAction,
      selectedTool,
      toolFilter,
      draft,
      queued,
      setQueued,
      outgoing,
      setOutgoing,
      sidebarOpen,
      rightOpen,
      toggleSidebar: () => setSidebarOpen((o) => !o),
      toggleRight: () => setRightPref(!rightOpen),
      toggleFocus: () => {
        const focused = !sidebarOpen && !rightOpen;
        setSidebarOpen(focused);
        setRightPref(focused);
      },
      sidebarWidth,
      panelWidth,
      setSidebarWidth: (w) => setSidebarWidthState(clamp(w, SIDEBAR_W.min, SIDEBAR_W.max)),
      setPanelWidth: (w) => setPanelWidthState(clamp(w, PANEL_W.min, PANEL_W.max)),
      resetSidebarWidth: () => setSidebarWidthState(SIDEBAR_W.def),
      resetPanelWidth: () => setPanelWidthState(PANEL_W.def),
    }),
    [page, go, selectedAction, selectedTool, toolFilter, draft, queued, outgoing, sidebarOpen, rightOpen, sidebarWidth, panelWidth],
  );
  const navRef = useRef(nav);
  navRef.current = nav;

  // ---- global keys ----
  const keyState = useRef({ working, hasMessages: messages.length > 0 });
  keyState.current = { working, hasMessages: messages.length > 0 };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && ['1', '2', '3'].includes(e.key) && !overlayOpen()) {
        e.preventDefault();
        go(PAGES[Number(e.key) - 1]);
        return;
      }
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'n' && !overlayOpen()) {
        e.preventDefault();
        if (!keyState.current.working && keyState.current.hasMessages) {
          void run(window.hub.newConversation());
          go('assistant');
        }
        return;
      }
      if (mod && !e.shiftKey && !e.altKey && !overlayOpen()) {
        const k = e.key.toLowerCase();
        if (k === 'b') {
          e.preventDefault();
          navRef.current.toggleSidebar();
          return;
        }
        if (e.key === '\\') {
          e.preventDefault();
          navRef.current.toggleRight();
          return;
        }
        if (e.key === '.') {
          e.preventDefault();
          navRef.current.toggleFocus();
          return;
        }
      }
      if (e.key === '?' && plainKey(e)) {
        e.preventDefault();
        setShortcutsOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [go, run]);

  // ---- paste a server config anywhere (outside text fields) ----
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target) || overlayOpen()) return;
      const parsed = parseServerJson(e.clipboardData?.getData('text/plain') ?? '');
      if (!parsed) return;
      e.preventDefault();
      setServerDialog({ open: true, json: JSON.stringify(parsed.config, null, 2) });
      if (parsed.more) notify(`The paste has ${parsed.more + 1} servers. Adding the first one; paste the others one at a time`);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [notify]);

  // ---- drop files: copied into sandbox/inbox, their paths go into the composer ----
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDragging(false);
    };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = [...(e.dataTransfer?.files ?? [])].slice(0, 10);
      const paths: string[] = [];
      for (const f of files) {
        const p = await run(window.hub.importFile(f));
        if (p) paths.push(p);
      }
      if (!paths.length) return;
      navRef.current.insert(paths.join('\n'));
      notify(paths.length === 1 ? `Copied ${files[0].name} into the sandbox` : `Copied ${paths.length} files into the sandbox`);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [run, notify]);

  // ---- a queued message is sent when the run ends; after Stop it goes back to the composer ----
  const wasWorking = useRef(working);
  useEffect(() => {
    const ended = wasWorking.current && !working;
    wasWorking.current = working;
    if (!ended || !queued) return;
    setQueued(undefined);
    if (lastRun?.cancelled) {
      setDraft({ text: queued, n: next() });
      notify('Stopped. Your queued message is back in the composer');
      return;
    }
    void window.hub.send(queued).then((r) => {
      if (r.ok) return;
      setDraft({ text: queued, n: next() });
      notify(r.error, 'error');
    });
  }, [working, queued, lastRun, notify]);

  // a new approval should never go unseen
  const waiting = store.pendingApprovals.length;
  useEffect(() => {
    if (waiting > 0) go('assistant');
  }, [waiting, go]);

  // focus the page heading on a page change, so it is announced (the Assistant focuses its composer)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (page === 'assistant') return;
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.main .page-title')?.focus({ preventScroll: true }));
  }, [page]);

  return (
    <HubContext.Provider value={store}>
      <NavContext.Provider value={nav}>
        <Tooltip.Provider delay={400}>
          {store.startupError && (
            <div className="banner" role="alert">
              Startup problem: {store.startupError}
            </div>
          )}
          <div
            className="shell"
            data-sidebar={sidebarOpen ? 'open' : 'closed'}
            data-right={rightOpen ? 'open' : 'closed'}
            style={
              {
                '--sidebar-full': `${sidebarWidth}px`,
                '--sidebar-w': sidebarOpen ? `${sidebarWidth}px` : '0px',
                '--side-panel-full': `${panelWidth}px`,
                '--side-panel-w': rightOpen ? `${panelWidth}px` : '0px',
                ...(store.startupError ? { height: 'calc(100% - 37px)' } : {}),
              } as React.CSSProperties
            }
          >
            <Sidebar />
            {sidebarOpen && (
              <ResizeHandle side="left" width={sidebarWidth} min={SIDEBAR_W.min} max={SIDEBAR_W.max} label="Resize sidebar" onChange={nav.setSidebarWidth} onReset={nav.resetSidebarWidth} />
            )}
            {rightOpen && (
              <ResizeHandle side="right" width={panelWidth} min={PANEL_W.min} max={PANEL_W.max} label="Resize side panel" onChange={nav.setPanelWidth} onReset={nav.resetPanelWidth} />
            )}
            {page === 'assistant' ? <AssistantPage /> : page === 'activity' ? <ActivityPage /> : <ToolsPage />}
          </div>
          {dragging && (
            <div className="drop-overlay" aria-hidden="true">
              <div className="drop-card">
                <FileDown />
                <span>Drop to copy into the sandbox</span>
                <span className="small t3">The file path goes into your message</span>
              </div>
            </div>
          )}
          <ServerDialog
            open={serverDialog.open}
            editId={serverDialog.editId}
            initialJson={serverDialog.json}
            onClose={() => setServerDialog((d) => ({ ...d, open: false }))}
          />
          <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} />
          <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
          <Toaster
            position="bottom-right"
            toastOptions={{ unstyled: true, classNames: { toast: 'toast', error: 'toast-error', actionButton: 'toast-action' } }}
          />
        </Tooltip.Provider>
      </NavContext.Provider>
    </HubContext.Provider>
  );
}
