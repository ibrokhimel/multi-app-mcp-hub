import { app, BrowserWindow, ipcMain, Notification, screen, shell } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { Hub, type CoreEvent } from 'mcp-core';
import type { HubEvent, Result, Snapshot } from '../shared/api.js';
import { SessionStore, titleFrom, type StoredSession } from './sessions.js';
import { runSmoke } from './smoke.js';
import { Transcript } from './transcript.js';

/** Project root = parent of the app/ workspace (config/, demo/, packages/ live there). */
const ROOT = resolve(app.getAppPath(), '..');

const SETTINGS_PATH = join(ROOT, 'data', 'settings.json');

interface Settings {
  /** last model picked in the UI; '' = Claude Code default */
  model?: string;
  /** reasoning effort; '' = the model's default */
  effort?: string;
  /** YOLO mode: calls that would wait for approval run at once. Off unless the user switched it on. */
  yolo?: boolean;
}

function readSettings(): Settings {
  try {
    return JSON.parse(readFileSync(SETTINGS_PATH, 'utf8')) as Settings;
  } catch {
    return {};
  }
}

function writeSettings(patch: Settings): void {
  mkdirSync(dirname(SETTINGS_PATH), { recursive: true });
  writeFileSync(SETTINGS_PATH, JSON.stringify({ ...readSettings(), ...patch }, null, 2));
}

const hub = new Hub({ rootDir: ROOT });

// ---- sessions ------------------------------------------------------------------
// smoke runs use their own folder, so they never touch the user's conversations
const SESSIONS_DIR = join(ROOT, 'data', process.env.MCPHUB_SMOKE === '1' ? 'sessions-smoke' : 'sessions');
if (process.env.MCPHUB_SMOKE === '1') rmSync(SESSIONS_DIR, { recursive: true, force: true });
const sessions = new SessionStore(SESSIONS_DIR);
/** the open conversation; undefined until its first message is sent */
let activeSession: StoredSession | undefined;
let saveTimer: NodeJS.Timeout | undefined;
/** the open conversation changed since it was last written; only then does it move up the list */
let unsaved = false;
const transcript = new Transcript();
let startupError: string | undefined;
let dashboard: BrowserWindow | undefined;

// ---- broadcasting --------------------------------------------------------------

function broadcast(event: HubEvent): void {
  if (dashboard && !dashboard.isDestroyed()) dashboard.webContents.send('hub:event', event);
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

/** Writes the open conversation to disk. The first message creates it. */
function saveSession(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = undefined;
  if (!unsaved) return;
  if (!transcript.messages.some((m) => m.role === 'user')) return;
  const isNew = !activeSession;
  const s = activeSession ?? sessions.create();
  s.messages = transcript.messages;
  s.lastRun = transcript.lastRun;
  s.sdkSessionId = hub.sessionId ?? s.sdkSessionId;
  s.updatedAt = Date.now();
  if (!s.titleEdited) s.title = titleFrom(s.messages);
  activeSession = s;
  try {
    sessions.save(s);
  } catch (err) {
    console.error('[sessions] could not save:', err);
    return;
  }
  unsaved = false;
  if (isNew) broadcastSessions();
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveSession();
    broadcastSessions();
  }, 800);
}

function broadcastSessions(): void {
  broadcast({ type: 'sessions', sessions: sessions.list(), activeSessionId: activeSession?.id });
}

/** Opens a stored conversation, or an empty one (`undefined`). */
function openSession(id: string | undefined): void {
  if (hub.busy) throw new Error('The assistant is still working. Wait or press Stop first.');
  saveSession();
  const s = id ? sessions.get(id) : undefined;
  if (id && !s) throw new Error('That conversation no longer exists.');
  if (s) {
    transcript.load(s.messages, s.lastRun);
    hub.resumeSession(s.sdkSessionId);
  } else {
    transcript.clear();
    hub.newConversation();
  }
  activeSession = s;
  unsaved = false;
  broadcast({ type: 'snapshot', snapshot: snapshot() });
}

hub.on((event: CoreEvent) => {
  const changed = transcript.apply(event);
  if (changed) {
    unsaved = true;
    // the first message makes the conversation appear in the list at once
    if (event.type === 'message' && event.role === 'user') saveSession();
    else scheduleSave();
  }
  if (event.type === 'run_finished') {
    saveSession();
    broadcastSessions();
  }
  // partial text is delivered through the transcript only
  if (!(event.type === 'message' && event.partial)) broadcast(event);
  if (changed) scheduleTranscript();
  if (event.type === 'approval_required') onApprovalRequired(`${event.server} ${event.tool}`);
  if (event.type === 'run_finished') onRunFinished(event.ok, event.cancelled, event.durationMs, event.error);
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
    model: hub.model,
    effort: hub.effort,
    yolo: hub.yolo,
    sessions: sessions.list(),
    activeSessionId: activeSession?.id,
    startupError,
  };
}

function inBackground(): boolean {
  return !!dashboard && !dashboard.isDestroyed() && (dashboard.isMinimized() || !dashboard.isVisible() || !dashboard.isFocused());
}

/** OS notification; clicking it brings the window back. Skipped in smoke mode and when unsupported. */
function notify(title: string, body: string): void {
  if (process.env.MCPHUB_SMOKE === '1' || !Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  n.on('click', () => showDashboard());
  n.show();
}

/** Approval needs the user's eyes: flash the taskbar and notify when the window is in the background. */
function onApprovalRequired(what: string): void {
  if (!inBackground()) return;
  dashboard!.flashFrame(true);
  notify('Approval needed', `${what} is waiting for you in MCP Hub`);
}

/** A run that finished while the user looked elsewhere (and took a while) gets a notification. */
function onRunFinished(ok: boolean, cancelled: boolean, durationMs: number, error?: string): void {
  if (cancelled || durationMs < 5000 || !inBackground()) return;
  notify(ok ? 'Done' : 'Stopped', ok ? `Finished in ${Math.round(durationMs / 1000)}s` : (error ?? 'The run ended with an error'));
}

/** Largest file that can be dropped into the window (copied into sandbox/inbox). */
const MAX_IMPORT = 20 * 1024 * 1024;

/** Copies a dropped file into sandbox/inbox without overwriting, and returns the new absolute path. */
function importFile(source: string): string {
  if (typeof source !== 'string' || !source) throw new Error('No file to import.');
  const st = statSync(source);
  if (!st.isFile()) throw new Error('Only files can be dropped, not folders.');
  if (st.size > MAX_IMPORT) throw new Error('The file is larger than 20 MB.');
  const inbox = join(hub.paths.sandbox, 'inbox');
  mkdirSync(inbox, { recursive: true });
  const ext = extname(source);
  const stem = basename(source, ext).replace(/[^\w.-]+/g, '-').slice(0, 80) || 'file';
  let target = join(inbox, `${stem}${ext}`);
  for (let i = 2; existsSync(target); i++) target = join(inbox, `${stem}-${i}${ext}`);
  copyFileSync(source, target);
  return target;
}

// ---- windows -------------------------------------------------------------------

const preload = join(import.meta.dirname, '../preload/index.cjs');

function loadRenderer(win: BrowserWindow): void {
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'));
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
  // never open larger than the usable screen (high display scaling leaves fewer pixels than the screen's name suggests)
  const area = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: Math.min(1320, area.width),
    height: Math.min(860, area.height),
    minWidth: Math.min(980, area.width),
    minHeight: Math.min(620, area.height),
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
  win.on('focus', () => win.flashFrame(false));
  loadRenderer(win);
  return win;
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
      unsaved = true;
      scheduleTranscript();
    });
  });
  handle('hub:cancel', () => hub.cancel());
  handle('hub:setModel', (model: string | null) => {
    hub.setModel(model || undefined);
    writeSettings({ model: model || '' });
    broadcast({ type: 'snapshot', snapshot: snapshot() });
  });
  handle('hub:setEffort', (effort: string | null) => {
    hub.setEffort(effort || undefined);
    writeSettings({ effort: effort || '' });
    broadcast({ type: 'snapshot', snapshot: snapshot() });
  });
  handle('hub:setYolo', (on: boolean) => {
    hub.setYolo(!!on);
    writeSettings({ yolo: !!on });
    broadcast({ type: 'snapshot', snapshot: snapshot() });
  });
  handle('hub:approve', (id: string, remember?: boolean, input?: Record<string, unknown>) => hub.approve(id, !!remember, input ?? undefined));
  handle('hub:deny', (id: string, reason?: string) => hub.deny(id, typeof reason === 'string' ? reason : undefined));
  handle('hub:importFile', (path: string) => importFile(path));
  handle('hub:newConversation', () => openSession(undefined));
  handle('sessions:switch', (id: string) => openSession(String(id)));
  handle('sessions:rename', (id: string, title: string) => {
    saveSession();
    sessions.rename(String(id), String(title));
    if (activeSession?.id === id) activeSession = sessions.get(id);
    broadcastSessions();
  });
  handle('sessions:delete', (id: string) => {
    if (activeSession?.id === id) openSession(undefined);
    sessions.remove(String(id));
    broadcastSessions();
  });
  handle('sessions:restore', (id: string) => {
    if (!sessions.restore(String(id))) throw new Error('It can no longer be restored.');
    broadcastSessions();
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

// smoke runs may start next to a normal instance, so they skip the lock
const single = process.env.MCPHUB_SMOKE === '1' || app.requestSingleInstanceLock();
if (!single) app.quit();
app.on('second-instance', () => showDashboard());

app.whenReady().then(async () => {
  registerIpc();
  dashboard = createDashboard();
  try {
    await hub.init();
    // a model picked in the UI wins over CLAUDE_MODEL in .env; '' = the Claude Code default
    const saved = readSettings().model;
    if (saved !== undefined) hub.setModel(saved || undefined);
    const { effort, yolo } = readSettings();
    if (effort) hub.setEffort(effort);
    // smoke runs always start with approvals on, whatever the last session chose
    if (yolo && process.env.MCPHUB_SMOKE !== '1') hub.setYolo(true);
  } catch (err) {
    startupError = err instanceof Error ? err.message : String(err);
  }
  broadcast({ type: 'snapshot', snapshot: snapshot() });

  app.on('activate', () => showDashboard());

  if (process.env.MCPHUB_SMOKE === '1') {
    void runSmoke({ hub, root: ROOT, getDashboard: () => dashboard });
  }
});

app.on('will-quit', () => {
  saveSession();
  void hub.shutdown();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
