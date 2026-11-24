/**
 * Self-driving smoke test of the real app (enabled with MCPHUB_SMOKE=1).
 * Captures screenshots of both windows at each stage, records renderer errors,
 * optionally runs MCPHUB_SMOKE_PROMPT (approving each request after capturing the approval UI),
 * writes data/smoke-result.json and quits. Used to produce docs/screenshots and test evidence.
 */
import { app, type BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Hub } from 'mcp-core';

interface SmokeDeps {
  hub: Hub;
  root: string;
  getDashboard: () => BrowserWindow | undefined;
  getIsland: () => BrowserWindow | undefined;
  setIslandMode: (mode: 'collapsed' | 'expanded') => void;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runSmoke(deps: SmokeDeps): Promise<void> {
  const { hub, root } = deps;
  const shotsDir = join(root, 'docs', 'screenshots');
  mkdirSync(shotsDir, { recursive: true });
  const errors: string[] = [];
  const shots: string[] = [];

  for (const [name, w] of [['dashboard', deps.getDashboard()], ['island', deps.getIsland()]] as const) {
    w?.webContents.on('console-message', (e) => {
      const level = (e as unknown as { level: string | number }).level;
      if (level === 'error' || level === 3) errors.push(`${name}: ${(e as unknown as { message: string }).message}`);
    });
    w?.webContents.on('render-process-gone', (_e, d) => errors.push(`${name}: renderer gone (${d.reason})`));
  }

  async function capture(label: string): Promise<void> {
    for (const [name, w] of [['dashboard', deps.getDashboard()], ['island', deps.getIsland()]] as const) {
      if (!w || w.isDestroyed() || !w.isVisible()) continue;
      const img = await w.webContents.capturePage();
      const file = `${name}-${label}.png`;
      writeFileSync(join(shotsDir, file), img.toPNG());
      shots.push(file);
    }
  }

  await wait(2500);
  await capture('01-ready');

  const prompt = process.env.MCPHUB_SMOKE_PROMPT;
  let run: unknown;
  if (prompt) {
    let approvals = 0;
    const off = hub.on((e) => {
      if (e.type === 'approval_required') {
        approvals++;
        void (async () => {
          await wait(1200);
          if (approvals === 1) await capture('03-approval');
          hub.approve(e.id);
          if (approvals === 1) deps.setIslandMode('collapsed');
        })();
      }
      if (e.type === 'tool_call_started' && !shots.some((s) => s.includes('02-working'))) {
        void wait(300).then(() => capture('02-working'));
      }
      if (e.type === 'run_finished') run = e;
    });
    const done = hub.send(prompt);
    await done;
    off();
    await wait(2000);
    deps.setIslandMode('expanded');
    await wait(900);
    await capture('04-done');
  }

  const result = {
    at: new Date().toISOString(),
    servers: hub.listServers().map((s) => ({ id: s.id, status: s.status, tools: s.tools.length, error: s.error })),
    actions: hub.listActions().slice(-20).map((a) => ({ server: a.server, tool: a.tool, status: a.status, approval: a.approval })),
    run,
    rendererErrors: errors,
    screenshots: shots,
  };
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(join(root, 'data', 'smoke-result.json'), JSON.stringify(result, null, 2));
  console.log('[smoke] done', JSON.stringify({ errors: errors.length, shots: shots.length }));
  app.quit();
}
