/**
 * Self-driving smoke test of the real app (enabled with MCPHUB_SMOKE=1).
 * Captures screenshots of the window at each stage, records renderer errors,
 * optionally runs MCPHUB_SMOKE_PROMPT (approving each request after capturing the approval UI),
 * writes data/smoke-result.json and quits. Used to produce docs/screenshots and test evidence.
 */
import { app, type BrowserWindow } from 'electron';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hub } from 'mcp-core';

interface SmokeDeps {
  hub: Hub;
  root: string;
  getDashboard: () => BrowserWindow | undefined;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runSmoke(deps: SmokeDeps): Promise<void> {
  const { hub, root } = deps;
  const shotsDir = join(root, 'docs', 'screenshots');
  mkdirSync(shotsDir, { recursive: true });
  const errors: string[] = [];
  const shots: string[] = [];

  for (const [name, w] of [['dashboard', deps.getDashboard()]] as const) {
    w?.webContents.on('console-message', (e) => {
      const level = (e as unknown as { level: string | number }).level;
      if (level === 'error' || level === 3) errors.push(`${name}: ${(e as unknown as { message: string }).message}`);
    });
    w?.webContents.on('render-process-gone', (_e, d) => errors.push(`${name}: renderer gone (${d.reason})`));
  }

  async function capture(label: string): Promise<void> {
    for (const [name, w] of [['dashboard', deps.getDashboard()]] as const) {
      if (!w || w.isDestroyed() || !w.isVisible()) continue;
      const img = await w.webContents.capturePage();
      const file = `${name}-${label}.png`;
      writeFileSync(join(shotsDir, file), img.toPNG());
      shots.push(file);
    }
  }

  await wait(2500);
  await capture('01-ready');

  /** runs JS in the page; failures are recorded as renderer errors */
  const js = async (label: string, code: string) => {
    const w = deps.getDashboard();
    if (!w || w.isDestroyed()) return;
    await w.webContents.executeJavaScript(code).catch((err: Error) => errors.push(`${label}: ${err.message}`));
  };
  const key = (k: string, extra = '') => `document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true${extra} }))`;

  // exercises the effort option end to end (the model must accept it)
  hub.setEffort('low');
  const prompt = process.env.MCPHUB_SMOKE_PROMPT;
  let run: unknown;
  let yoloResult: unknown;
  let sessionCheck: unknown;
  let flightCheck: unknown;
  /** how the first approval was given: through the keyboard in the real UI, or the fallback */
  let approvedBy: 'keyboard' | 'fallback' | undefined;
  if (prompt) {
    let approvals = 0;
    let queuedShot = false;
    const resolved = new Set<string>();
    const off = hub.on((e) => {
      if (e.type === 'approval_resolved') resolved.add(e.id);
      if (e.type === 'approval_required') {
        approvals++;
        const first = approvals === 1;
        void (async () => {
          await wait(1200);
          if (!first) return hub.approve(e.id);
          await capture('03-approval');
          // E opens the argument editor; Esc returns to Claude's arguments
          await js('approval edit', key('e'));
          await wait(500);
          await capture('13-approval-edit');
          await js('approval edit esc', `document.querySelector('.order-edit textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
          await wait(300);
          // Allow is focused, so a real Enter key press allows it
          const w = deps.getDashboard();
          w?.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
          w?.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
          w?.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
          await wait(1000);
          approvedBy = resolved.has(e.id) ? 'keyboard' : 'fallback';
          if (!resolved.has(e.id)) hub.approve(e.id);
        })();
      }
      if (e.type === 'tool_call_started' && !shots.some((s) => s.includes('02-working'))) {
        void wait(300).then(() => capture('02-working'));
      }
      // type ahead: queue a message during the run, capture the chip, then remove it again
      if (e.type === 'tool_call_started' && !queuedShot) {
        queuedShot = true;
        void (async () => {
          await wait(600);
          await js(
            'queue',
            `(() => { const ta = document.querySelector('.composer textarea'); if (!ta) return;
              Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Then list the reports folder');
              ta.dispatchEvent(new Event('input', { bubbles: true }));
              setTimeout(() => ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), 50); })()`,
          );
          await wait(500);
          await capture('14-queued');
          await js('unqueue', `document.querySelector('.queued .icon-btn')?.click()`);
        })();
      }
      if (e.type === 'run_finished') run = e;
    });
    const done = hub.send(prompt);
    await done;
    off();
    await wait(2000);
    await capture('04-done');
  }

  // tour the other screens by clicking through the real UI
  const ui = async (label: string, js: string, settle = 700) => {
    const w = deps.getDashboard();
    if (!w || w.isDestroyed()) return;
    await w.webContents.executeJavaScript(js).catch((err: Error) => errors.push(`tour ${label}: ${err.message}`));
    await wait(settle);
    await capture(label);
  };
  const click = (sel: string, i = 0) => `document.querySelectorAll(${JSON.stringify(sel)})[${i}]?.click()`;
  const esc = `document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`;
  await ui('05-model-menu', click('.model-btn'));
  await ui('06-activity', `${esc}; setTimeout(() => ${key('2', ', ctrlKey: true')}, 300)`, 1000);
  await ui('07-tools', `${click('.nav-item', 2)}; setTimeout(() => ${click('.tool-row', 1)}, 100)`);
  await ui('08-add-application', click('.add-app'));
  await ui('09-command-menu', `${esc}; setTimeout(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })), 400)`, 1200);
  await ui('10-shortcuts', `${esc}; setTimeout(() => ${key('?')}, 400)`, 1000);
  await ui('11-tools-filtered', `${esc}; setTimeout(() => ${click('.app-main', 2)}, 400)`, 1000);
  // pasting a Claude Desktop style config anywhere opens Add application, filled in
  const pasted = JSON.stringify({ mcpServers: { sqlite: { command: 'uvx', args: ['mcp-server-sqlite', '--db-path', 'notes.db'] } } });
  await ui(
    '15-paste-config',
    `${esc}; setTimeout(() => { const dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(pasted)}); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); }, 400)`,
    1000,
  );
  await js('close paste dialog', click('.dialog-foot .btn-secondary'));
  await wait(500);
  // effort menu, then YOLO: confirm dialog, badge, and a real write that must not ask
  await ui('16-effort-menu', `${esc}; ${key('1', ', ctrlKey: true')}; setTimeout(() => ${click('.model-btn', 1)}, 700)`, 1200);
  await js('close effort menu', esc);
  await wait(700);
  await ui('17-yolo-on', click('.yolo-btn'), 1200);
  let yoloPrompts = 0;
  const offYolo = hub.on((e) => {
    if (e.type === 'approval_required') yoloPrompts++;
  });
  await hub.send('Create a report called smoke-yolo with one section titled Check whose body says ok. Overwrite it if it already exists.');
  offYolo();
  await wait(1500);
  await capture('18-yolo-done');
  yoloResult = { approvalPrompts: yoloPrompts, approvals: hub.listActions().slice(-3).map((a) => `${a.tool}:${a.approval}`) };
  await js('yolo off', click('.yolo-badge'));
  await wait(600);
  // a receipt in the conversation opens its action in Activity, flashed
  await ui('12-activity-from-receipt', `${key('1', ', ctrlKey: true')}; setTimeout(() => ${click('.receipt')}, 600)`, 1000);


  // sessions: a second conversation, switching back, then the panels
  const w0 = () => deps.getDashboard();
  const read = async (code: string): Promise<unknown> => w0()?.webContents.executeJavaScript(code).catch((err: Error) => { errors.push(`read: ${err.message}`); return undefined; });
  await ui('20-new-conversation', click('.new-chat'), 900);
  // send through the real UI and capture the frames of the flight and of the live status
  await js('type', `(() => { const ta = document.querySelector('.composer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, 'Reply with just the word hello.'); ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await wait(250);
  // count the flights that really ran (a clone still in the page after the commit) and record the clone's path per frame
  await js('watch flight', `(() => {
    const w = window; w.__flights = 0; w.__path = []; w.__liveMounts = 0;
    new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) {
      if (!(n instanceof HTMLElement)) continue;
      if (n.hasAttribute('data-flight') && n.isConnected) w.__flights++;
      if (n.classList?.contains('live-status') || n.querySelector?.('.live-status')) w.__liveMounts++;
    } }).observe(document.body, { childList: true, subtree: true });
    const t0 = performance.now();
    const tick = () => { const c = document.querySelector('[data-flight]'); if (c) { const r = c.getBoundingClientRect(); w.__path.push([Math.round(performance.now() - t0), Math.round(r.left), Math.round(r.top)]); } if (performance.now() - t0 < 3000) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  })()`);
  await js('send', `document.querySelector('.composer textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  for (const label of ['a', 'b', 'c', 'd', 'e', 'f']) {
    await capture(`26-send-${label}`);
    await wait(label === 'e' ? 400 : 10);
  }
  for (let i = 0; i < 120 && hub.busy; i++) await wait(500);
  await wait(2000);
  flightCheck = await read(`(() => {
    const w = window; const landed = [...document.querySelectorAll('.conversation .turn-user')].at(-1)?.getBoundingClientRect();
    return { flights: w.__flights, liveStatusMounts: w.__liveMounts, clonesLeft: document.querySelectorAll('[data-flight]').length, frames: w.__path.length, path: w.__path.filter((_, i, a) => i % 3 === 0 || i === a.length - 1), userBubbles: document.querySelectorAll('.turn-user').length, landed: landed && [Math.round(landed.left), Math.round(landed.top)] };
  })()`);
  const listed = await read(`[...document.querySelectorAll('[data-session]')].map((e) => e.querySelector('.session-title')?.textContent)`);
  await capture('21-sessions-list');
  await ui('22-switch-back', click('[data-session]', 1), 1200);
  const reopened = await read(`document.querySelector('.turn-user')?.textContent?.slice(0, 40)`);
  await ui('22b-reasoning-open', `(() => { const h = document.querySelector('.reasoning-head'); h?.scrollIntoView({ block: 'center' }); h?.click(); })()`, 900);
  await ui('23-sidebar-hidden', key('b', ', ctrlKey: true'), 900);
  const afterBoth = await read(`(() => { const d = document.querySelector('.shell').dataset; return d.sidebar + '/' + d.right })()`);
  await ui('24-focus-mode', `${key('b', ', ctrlKey: true')}; setTimeout(() => ${key('.', ', ctrlKey: true')}, 500)`, 1200);
  const focus = await read(`(() => { const d = document.querySelector('.shell').dataset; return d.sidebar + '/' + d.right })()`);
  await ui('25-panels-back', key('.', ', ctrlKey: true'), 900);
  const restored = await read(`(() => { const d = document.querySelector('.shell').dataset; return d.sidebar + '/' + d.right })()`);
  // did any stored turn carry a reasoning summary?
  let withReasoning = 0;
  try {
    for (const f of readdirSync(join(root, 'data', 'sessions-smoke'))) {
      const st = JSON.parse(readFileSync(join(root, 'data', 'sessions-smoke', f), 'utf8')) as { messages: { thinking?: string }[] };
      withReasoning += st.messages.filter((m) => m.thinking).length;
    }
  } catch {
    // no sessions folder: nothing to count
  }
  sessionCheck = { withReasoning, listed, reopened, afterSidebarToggle: afterBoth, focus, restored };

  const result = {
    at: new Date().toISOString(),
    servers: hub.listServers().map((s) => ({ id: s.id, status: s.status, tools: s.tools.length, error: s.error })),
    actions: hub.listActions().slice(-20).map((a) => ({ server: a.server, tool: a.tool, status: a.status, approval: a.approval })),
    run,
    approvedBy,
    yoloResult,
    sessionCheck,
    flightCheck,
    rendererErrors: errors,
    screenshots: shots,
  };
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(join(root, 'data', 'smoke-result.json'), JSON.stringify(result, null, 2));
  console.log('[smoke] done', JSON.stringify({ errors: errors.length, shots: shots.length }));
  app.quit();
}
