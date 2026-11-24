#!/usr/bin/env node
/**
 * Live end-to-end check of the core: real servers from config/servers.json,
 * real Claude (Agent SDK + logged-in Claude Code CLI).
 *
 * Usage:  node packages/core/scripts/live-smoke.mjs "your prompt" [--approve-all]
 * Without --approve-all every approval request is denied (safe default).
 */
import { join } from 'node:path';
import { Hub } from '../dist/index.js';

const root = join(import.meta.dirname, '../../..');
const prompt = process.argv[2] ?? 'Which applications are connected? Then list the files in the sandbox folder.';
const approveAll = process.argv.includes('--approve-all');

const hub = new Hub({ rootDir: root, actionLogPath: join(root, 'data', 'live-smoke-actions.jsonl') });
const t0 = Date.now();
const ts = () => `+${((Date.now() - t0) / 1000).toFixed(1)}s`;

hub.on((e) => {
  switch (e.type) {
    case 'servers_changed':
      break;
    case 'state':
      console.log(ts(), `[state] ${e.state}${e.detail ? ` (${e.detail})` : ''}`);
      break;
    case 'message':
      if (!e.partial) console.log(ts(), `[${e.role}] ${e.text}`);
      break;
    case 'tool_call_started':
      console.log(ts(), `[tool ▶] ${e.server}.${e.tool} ${JSON.stringify(e.args).slice(0, 200)}`);
      break;
    case 'tool_call_finished':
      console.log(ts(), `[tool ${e.ok ? '✔' : '✖'}] ${e.id} ${(e.ok ? e.result : e.error)?.toString().slice(0, 200).replace(/\n/g, ' ⏎ ')}`);
      break;
    case 'approval_required':
      console.log(ts(), `[approval?] ${e.server}.${e.tool} — ${e.reason} -> ${approveAll ? 'APPROVE' : 'DENY'}`);
      setTimeout(() => (approveAll ? hub.approve(e.id) : hub.deny(e.id)), 10);
      break;
    case 'run_finished':
      console.log(ts(), `[run] ok=${e.ok} cancelled=${e.cancelled} ${e.error ?? ''} ${e.durationMs}ms cost=$${e.costUsd ?? '?'}`);
      break;
  }
});

await hub.init();
for (const s of hub.listServers()) {
  console.log(`[server] ${s.id.padEnd(10)} ${s.status.padEnd(10)} tools=${String(s.tools.length).padEnd(3)} ${s.error ?? ''}`);
}
console.log(`\n> ${prompt}\n`);
await hub.send(prompt);
await hub.shutdown();
process.exit(0);
