import { app, BrowserWindow, globalShortcut, ipcMain, screen, shell } from 'electron';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { Hub, type CoreEvent } from 'mcp-core';
import type { HubEvent, IslandMode, Result, Snapshot } from '../shared/api.js';
import { runSmoke } from './smoke.js';
import { Transcript } from './transcript.js';

/** Project root = parent of the app/ workspace (config/, demo/, packages/ live there). */
const ROOT = resolve(app.getAppPath(), '..');
const ISLAND_SIZE: Record<IslandMode, { width: number; height: number }> = {
  collapsed: { width: 440, height: 72 },
  expanded: { width: 600, height: 640 },
};
const ISLAND_SHORTCUT = 'CommandOrControl+Shift+Space';

const hub = new Hub({ rootDir: ROOT });
const transcript = new Transcript();
let startupError: string | undefined;
let dashboard: BrowserWindow | undefined;
let island: BrowserWindow | undefined;
let islandMode: IslandMode = 'collapsed';

// ---- broadcasting --------------------------------------------------------------

function broadcast(event: HubEvent): void {
  for (const w of [dashboard, island]) {
    if (w && !w.isDestroyed()) w.webContents.send('hub:event', event);
  }
}

/** Streaming text produces many deltas; coalesce transcript pushes to ~30 fps. */
let transcriptTimer: NodeJS.Timeout | undefined;
function scheduleTranscript(): void {
  if (transcriptTimer) return;
  transcriptTimer = setTimeout(() => {
    transcriptTimer = undefined;
    broadcast({ type: 'transcript', messages: transcript.messages });
  }, 33);
}

hub.on((event: CoreEvent) => {
  const changed = transcript.apply(event);
  // partial text is delivered through the transcript only
  if (!(event.type === 'message' && event.partial)) broadcast(event);
  if (changed) scheduleTranscript();
  if (event.type === 'approval_required') onApprovalRequired();
});

function snapshot(): Snapshot {
  return {
    servers: hub.listServers(),
    actions: hub.listActions(),
    messages: transcript.messages,
    state: hub.state,
    stateDetail: transcript.stateDetail,
    busy: hub.busy,
    pendingApprovals: [...transcript.pending.values()],
    lastRun: transcript.lastRun,
    paths: hub.paths,
    startupError,
  };
}

/** Approval needs the user's eyes: make sure some window shows it. */
function onApprovalRequired(): void {
  const visibleDashboard = dashboard && !dashboard.isDestroyed() && dashboard.isVisible() && !dashboard.isMinimized();
  if (!visibleDashboard) {
    showIsland();
    setIslandMode('expanded');
  }
}

// ---- windows -------------------------------------------------------------------

const preload = join(import.meta.dirname, '../preload/index.cjs');

function loadRenderer(win: BrowserWindow, view: 'dashboard' | 'island'): void {
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${view}`);
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { hash: view });
}

function hardenWindow(win: BrowserWindow): void {
  // external links open in the browser; the app never navigates away from its own UI
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(process.env.ELECTRON_RENDERER_URL ?? 'file://')) e.preventDefault();
  });
}

function createDashboard(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 980,
    minHeight: 620,
    title: 'MCP Hub',
    backgroundColor: '#0e1014',
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  hardenWindow(win);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    dashboard = undefined;
  });
  loadRenderer(win, 'dashboard');
  return win;
}

function islandBounds(mode: IslandMode) {
  const { workArea } = screen.getPrimaryDisplay();
  const size = ISLAND_SIZE[mode];
  return { x: Math.round(workArea.x + (workArea.width - size.width) / 2), y: workArea.y + 10, ...size };
}

function createIsland(): BrowserWindow {
  const win = new BrowserWindow({
    ...islandBounds('collapsed'),
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: 'MCP Hub Island',
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  hardenWindow(win);
  win.on('closed', () => {
    island = undefined;
  });
  loadRenderer(win, 'island');
  return win;
}

function showIsland(): void {
  if (!island || island.isDestroyed()) island = createIsland();
  if (island.webContents.isLoading()) island.once('ready-to-show', () => island?.showInactive());
  else island.showInactive();
}

function setIslandMode(mode: IslandMode): void {
  islandMode = mode;
  if (!island || island.isDestroyed()) return;
  island.setBounds(islandBounds(mode), true);
  if (mode === 'expanded') island.focus();
  island.webContents.send('island:mode', mode);
}

function toggleIsland(): void {
  if (island && !island.isDestroyed() && island.isVisible()) {
    if (islandMode === 'collapsed') setIslandMode('expanded');
    else {
      setIslandMode('collapsed');
      island.hide();
    }
    return;
  }
  showIsland();
  setIslandMode('expanded');
}

function showDashboard(): void {
  if (!dashboard || dashboard.isDestroyed()) dashboard = createDashboard();
  if (dashboard.isMinimized()) dashboard.restore();
  dashboard.show();
  dashboard.focus();
}

// ---- IPC -----------------------------------------------------------------------

function handle<A extends unknown[], T>(channel: string, fn: (...args: A) => T | Promise<T>): void {
  ipcMain.handle(channel, async (_e, ...args: A): Promise<Result<T>> => {
    try {
      return { ok: true, data: await fn(...args) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return !!parent && (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel)));
}

function registerIpc(): void {
  ipcMain.handle('hub:snapshot', () => snapshot());

  handle('hub:send', (prompt: string) => {
    if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Type a request first.');
    if (hub.busy) throw new Error('The assistant is still working. Wait or press Stop.');
    // run in background; progress arrives as events
    void hub.send(prompt).catch((err: Error) => {
      transcript.notice(err.message, 'error');
      scheduleTranscript();
    });
  });
  handle('hub:cancel', () => hub.cancel());
  handle('hub:approve', (id: string, remember?: boolean) => hub.approve(id, !!remember));
  handle('hub:deny', (id: string) => hub.deny(id));
  handle('hub:newConversation', () => {
    hub.newConversation();
    transcript.clear();
    broadcast({ type: 'transcript', messages: transcript.messages });
  });

  handle('hub:addServer', (cfg: unknown) => hub.addServer(cfg));
  handle('hub:updateServer', (id: string, cfg: unknown) => hub.updateServer(id, cfg));
  handle('hub:removeServer', (id: string) => hub.removeServer(id));
  handle('hub:setServerEnabled', (id: string, enabled: boolean) => hub.setServerEnabled(id, enabled));
  handle('hub:setApprovalPolicy', (id: string, policy: 'always' | 'writes' | 'never') => hub.setApprovalPolicy(id, policy));
  handle('hub:reconnect', (id: string) => hub.reconnect(id));
  handle('hub:callTool', (serverId: string, tool: string, args: Record<string, unknown>) => hub.callTool(serverId, tool, args ?? {}));
  handle('hub:getServerConfig', (id: string) => hub.getServerConfig(id));

  ipcMain.handle('win:showDashboard', () => showDashboard());
  ipcMain.handle('win:toggleIsland', () => toggleIsland());
  ipcMain.handle('win:setIslandMode', (_e, mode: IslandMode) => setIslandMode(mode === 'expanded' ? 'expanded' : 'collapsed'));
  handle('shell:openPath', async (p: string) => {
    const target = resolve(p);
    const { sandbox, reports } = hub.paths;
    if (!isInside(target, sandbox) && !isInside(target, reports)) {
      throw new Error('Only files inside the sandbox or reports folder can be opened.');
    }
    const err = await shell.openPath(target);
    if (err) throw new Error(err);
  });
}

// ---- lifecycle -------------------------------------------------------------------

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
app.on('second-instance', () => showDashboard());

app.whenReady().then(async () => {
  registerIpc();
  dashboard = createDashboard();
  showIsland();
  if (!globalShortcut.register(ISLAND_SHORTCUT, toggleIsland)) {
    transcript.notice(`Shortcut ${ISLAND_SHORTCUT} is used by another app; use the island button instead.`, 'info');
  }
  try {
    await hub.init();
  } catch (err) {
    startupError = err instanceof Error ? err.message : String(err);
  }
  broadcast({ type: 'snapshot', snapshot: snapshot() });

  app.on('activate', () => showDashboard());

  if (process.env.MCPHUB_SMOKE === '1') {
    void runSmoke({ hub, root: ROOT, getDashboard: () => dashboard, getIsland: () => island, setIslandMode });
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  void hub.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
