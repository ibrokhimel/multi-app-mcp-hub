// Record a captioned walkthrough of MCP Hub (the real Electron app, real Claude, real MCP servers).
// Usage: node record_video.mjs <repo-root> <output-dir>
// Needs the `playwright` npm package (+ `npx playwright install ffmpeg`) and a built app (npm run build).
import { _electron as electron } from 'playwright';
import { join } from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.argv[2];
const OUT = process.argv[3];
const W = 1440, H = 900;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CAPTION = (t) => {
  let el = document.getElementById('__cap');
  if (!el) {
    el = document.createElement('div'); el.id = '__cap';
    Object.assign(el.style, { position: 'fixed', left: '50%', bottom: '96px', transform: 'translateX(-50%)',
      maxWidth: '78%', padding: '12px 22px', borderRadius: '12px', background: 'rgba(15,23,42,.9)',
      color: '#fff', font: '600 19px/1.35 system-ui,Segoe UI,sans-serif', zIndex: 2147483647,
      textAlign: 'center', boxShadow: '0 8px 30px rgba(0,0,0,.35)', pointerEvents: 'none', transition: 'opacity .25s' });
    document.body.appendChild(el);
  }
  el.style.opacity = t ? '1' : '0';
  if (t) el.textContent = t;
};

const app = await electron.launch({
  executablePath: join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'),
  args: ['.'],
  cwd: join(ROOT, 'app'),
});
const fit = await app.evaluate(({ BrowserWindow, screen }, [w, h]) => {
  const win = BrowserWindow.getAllWindows()[0];
  const wa = screen.getPrimaryDisplay().workArea;
  win.setSize(Math.min(w, wa.width), Math.min(h, wa.height)); win.center();
  win.setAlwaysOnTop(true, 'screen-saver'); win.focus();
  return { wa, scale: screen.getPrimaryDisplay().scaleFactor, size: win.getSize(), content: win.getContentBounds() };
}, [W, H]);
console.log('window', JSON.stringify(fit));
const pg = await app.firstWindow();
await pg.setViewportSize({ width: W, height: H }).catch(() => {});
await pg.waitForSelector('.composer textarea', { timeout: 60000 });
await wait(6000); // let the servers connect
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'gdigrab', '-framerate', '30', '-draw_mouse', '1', '-offset_x', String(fit.content.x), '-offset_y', String(fit.content.y), '-video_size', `${fit.content.width & ~1}x${fit.content.height & ~1}`, '-i', 'desktop',
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-pix_fmt', 'yuv420p',
  '-movflags', '+faststart', join(OUT, 'demo.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] });
await wait(1500);

const cap = async (t, hold = 0) => { await pg.evaluate(CAPTION, t); if (hold) await wait(hold); };
const key = (k) => pg.keyboard.press(k);

async function ask(prompt) {
  const ta = pg.locator('.composer textarea');
  await ta.click();
  await ta.pressSequentially(prompt, { delay: 18 });
  await wait(500);
  await key('Enter');
}

/** waits for the run to finish; approves each work order after showing it */
async function runToEnd({ approveCaption, timeout = 240000 } = {}) {
  const t0 = Date.now();
  let idle = 0, approvals = 0;
  await wait(1500);
  while (Date.now() - t0 < timeout) {
    const allow = pg.locator('.order-foot .btn-accent');
    if (await allow.count() && await allow.first().isVisible() && await allow.first().isEnabled()) {
      approvals++;
      if (approvals === 1 && approveCaption) await cap(approveCaption, 4500);
      await allow.first().hover(); await wait(600);
      await allow.first().click();
      await cap('Allowed. The write runs only after the user says yes', 0);
      idle = 0; await wait(1500); continue;
    }
    const busy = await pg.locator('.live-status').count();
    idle = busy ? 0 : idle + 1;
    if (idle >= 4) break;
    await wait(700);
  }
  await wait(1200);
}

async function scrollConversation(dy) {
  await pg.mouse.move(W * 0.45, H * 0.45);
  for (let i = 0; i < 8; i++) { await pg.mouse.wheel(0, dy / 8); await wait(150); }
}

// 1. ready
await cap('MCP Hub: one assistant, several real applications connected over the Model Context Protocol', 4000);
await cap('Sidebar: connected applications and their health (filesystem, GitHub, reports, FreeCAD)', 4000);

// 2. discovery
await cap('Tools page: every capability each server advertises, discovered at connect time', 0);
await pg.locator('.nav-item').nth(2).click(); await wait(1500);
await pg.locator('.tool-row').nth(1).click().catch(() => {}); await wait(3500);
await pg.locator('.app-main').nth(2).click().catch(() => {}); await wait(2500);
await key('Control+1'); await wait(1200);

// 3. multi-application workflow
await cap('Multi-app workflow: read from GitHub, write a document with the reports server', 3000);
await cap('', 0);
await ask('Find my most recently updated GitHub repository, then create a report called demo-latest-repo with its name, description, main language and last update. Overwrite it if it exists.');
await cap('Claude picks the tools. Each step appears live in the "This run" trace', 0);
await runToEnd({ approveCaption: 'Writes need permission: a work order shows the app, tool, reason and arguments' });
await cap('Done: the answer, tool receipts per application, timings and cost', 5000);
await scrollConversation(600); await wait(1500);

// 4. failed tool call
await cap('Error handling: ask for a file that does not exist', 2500);
await cap('', 0);
await ask('Read the file notes/q3-budget.txt from the sandbox and summarise it.');
await runToEnd();
await cap('The failed call turns red with the server message, and the assistant explains it', 5500);

// 5. visibility of actions
await cap('Activity: every tool call with arguments, result and approval decision', 0);
await key('Control+2'); await wait(1500);
await pg.locator('.trace-row, .action-row, [data-action]').first().click().catch(() => {});
await wait(4500);

// 6. adding an application
await cap('Adding an application: paste a Claude Desktop style config anywhere', 0);
await key('Control+1'); await wait(800);
const pasted = JSON.stringify({ mcpServers: { sqlite: { command: 'uvx', args: ['mcp-server-sqlite', '--db-path', 'notes.db'] } } });
await pg.evaluate((txt) => {
  const dt = new DataTransfer(); dt.setData('text/plain', txt);
  document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
}, pasted);
await wait(2000);
await cap('The Add application dialog fills itself in; a new server is one click away', 4500);
await pg.locator('.dialog-foot .btn-secondary').first().click().catch(() => {});
await wait(800);
await cap('Source and setup: see the README. Servers are listed in config/servers.json', 3500);
await cap('', 600);

ff.stdin.write('q');
await new Promise((r) => ff.on('close', r));
await app.close().catch((e) => console.log('close:', e.message));
console.log('VIDEO', join(OUT, 'demo.mp4'));
