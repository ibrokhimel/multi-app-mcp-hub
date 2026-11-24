# Task 3 — Multi-Application MCP Integration ("MCP Hub")

> Status: **Working.** All required functionality is implemented and verified live with 4 MCP servers (see [Testing](#testing-and-verification)).

MCP Hub is a desktop AI assistant (Electron + React) that operates several real applications through the **Model Context Protocol**. You type a request. Claude picks tools from the connected applications and runs them, and you watch every action and approve anything that changes data. The app has two windows:

- **Dashboard**: connected applications and their tools, a chat, a live activity timeline, approvals, and an *Add application* form.
- **Dynamic island**: an always-on-top pill at the top of the screen. You can chat from it, it shows what the assistant is doing, and it asks for approvals. Toggle it with `Ctrl+Shift+Space`.

| Connected application | Transport | Tools | Origin |
|---|---|---|---|
| **Filesystem** (sandboxed to `demo/sandbox`) | stdio | 16 | Official server `@modelcontextprotocol/server-filesystem` |
| **GitHub** | Streamable HTTP (`api.githubcopilot.com/mcp/`) | 46 | Official GitHub MCP server (remote) |
| **Reports**: Markdown + Word reports | stdio | 6 | **Own server, built in this task** (`packages/reports-server`) |
| **FreeCAD**: parametric CAD | stdio (Python, `uv`) | 22 | **Own server from Task 01** (`../01-freecad-mcp`) |

![Dashboard after a cross-application run](docs/screenshots/dashboard-04-done.png)

## Demo
- Demo script with the exact prompts: [`demo/demo-script.md`](demo/demo-script.md).
- Screenshots of a real run, captured by the app's self-driving smoke mode: [`docs/screenshots/`](docs/screenshots/). They show the ready, working, approval and done states for both windows.
- Reports produced by the cross-application workflows: [`docs/evidence/`](docs/evidence/).

## Setup and execution
Prerequisites: Windows 10/11 (macOS/Linux should work but are untested), **Node ≥ 20**, and the **Claude Code CLI**, logged in (`claude`, then log in once). No API key is needed. Optional: the **GitHub CLI** logged in (`gh auth login`) for GitHub, and **FreeCAD 1.1 + `uv`** with Task 01's AI Bridge addon for FreeCAD.

```powershell
cd 03-multi-app-mcp
npm install
copy .env.example .env     # optional; defaults work
npm run dev                # builds core + reports server, starts the Electron app
```
- GitHub token: read at startup from `gh auth token` and never written to disk. `GITHUB_TOKEN` in `.env` overrides it.
- FreeCAD: start FreeCAD with the AI Bridge addon from Task 01. Without it, the FreeCAD server still connects, and its tools return a clear "FreeCAD is not reachable" error.

Other commands:
```powershell
npm test                   # 48 unit + integration tests (core + reports server)
npm run typecheck
node packages/core/scripts/live-smoke.mjs "your prompt" [--approve-all]   # headless end-to-end run (real Claude, real servers)
$env:MCPHUB_SMOKE=1; $env:MCPHUB_SMOKE_PROMPT="..."; npx electron app   # self-driving UI run + screenshots (after npm run build)
```

## How it works
```
 ┌──────────── Electron main (Node) ─────────────┐        ┌──── renderer (React, sandboxed) ────┐
 │ mcp-core  Hub                                  │  IPC   │ Dashboard        Island             │
 │  ├ ServerManager ─ MCP client per server ──────┼─ tool  │  apps · chat ·   pill · chat ·      │
 │  │   (discovery, health, manual calls)         │  list  │  activity ·      approvals          │
 │  ├ AgentRunner ─ Claude Agent SDK ─ Claude Code│ events │  tools · approvals                  │
 │  │   canUseTool → approval policy ─────────────┼───────▶│                                     │
 │  └ ActionLog (data/actions.jsonl)              │◀───────┤ commands: send/stop/approve/deny/…  │
 └───────────────┬────────────────────────────────┘        └─────────────────────────────────────┘
                 │ stdio / HTTP (MCP)
   Filesystem · GitHub · Reports (own) · FreeCAD (own, Task 01)
```
1. **Configuration**: `config/servers.json` lists the servers. `${VAR}` placeholders are filled from `.env`, the environment, or `gh auth token`.
2. **Discovery**: `ServerManager` connects to every enabled server with the official MCP TypeScript SDK and lists its tools (paginated). It classifies each tool as read-only or data-changing from MCP annotations, falling back to a name heuristic marked "guessed" in the UI. It also reports connection errors in plain language.
3. **Agent loop**: `AgentRunner` sends the request to Claude via the **Claude Agent SDK**, which drives the user's logged-in Claude Code. Only MCP tools are allowed (`tools: []`); there is no shell and no file editing. The user's personal Claude Code settings, plugins and MCP servers are ignored, so runs are reproducible.
4. **Control**: every tool call passes through `canUseTool`. The server's policy (*Ask for changes* / *Always ask* / *Trusted*) decides whether it runs automatically or waits for **Allow / Allow for this session / Deny**. A denial goes back to Claude, which continues without that action.
5. **Visibility**: the core emits a small event stream (`state`, `tool_call_started/finished`, `approval_required`, `message`, `run_finished` …; see `packages/core/src/events.ts`). Both windows render only from these events. Every action is logged with arguments, result preview, duration and how it was approved.

## Connecting additional applications
Any MCP server can be added without code changes:
- **In the app**: *Add application* takes a stdio command or an HTTP URL, plus headers/env and an approval policy. It also accepts pasted JSON. The server is validated, saved to `config/servers.json`, connected, and its tools appear right away.
- **In config**: add an entry to `config/servers.json`:
  ```json
  { "id": "my-api", "name": "My service", "transport": "http", "url": "https://example.com/mcp",
    "headers": { "Authorization": "Bearer ${MY_SERVICE_TOKEN}" }, "approval": "writes" }
  ```
  ```json
  { "id": "sqlite", "name": "SQLite", "transport": "stdio", "command": "uvx",
    "args": ["mcp-server-sqlite", "--db-path", "${PROJECT_ROOT}/demo/sandbox/data.db"] }
  ```
  Put secrets in `.env` (git-ignored) and reference them as `${NAME}`.
- **Your own application**: copy `packages/reports-server` (about 200 lines: `McpServer` + `registerTool` + zod schemas). Set `readOnlyHint`/`destructiveHint` annotations so the approval policy works without guessing.
- **Not yet supported**: OAuth-only remote servers that need an interactive browser login. Bearer-token servers work. See [Next steps](#next-steps).

## Research summary
- **MCP host vs. client vs. server**: a *host* application owns one MCP *client* per *server*. Servers expose *tools* (JSON-Schema input, optional annotations such as `readOnlyHint`), resources and prompts over **stdio** (local process) or **Streamable HTTP** (remote). The older SSE transport is deprecated.
- **Agent loop options compared**: (a) the raw Anthropic Messages API with our own tool loop needs an API key and re-implements tool plumbing. (b) the **Claude Agent SDK** reuses the user's Claude Code login, has native MCP server support, streams partial messages and gives a `canUseTool` permission hook. (c) shelling out to `claude -p` makes permissions clumsy. We chose (b).
- **Server choice**: the npm `@modelcontextprotocol/server-github` package is *archived*. GitHub's official server is now `github/github-mcp-server`, which we use remotely so no Docker is needed. For filesystem we use the official reference server.
- **Security finding (important)**: the filesystem server supports MCP *roots* and **replaces** its allowed directories with the roots the client advertises. Claude Code advertises its working directory. The first live run therefore exposed the whole project instead of `demo/sandbox`. We fixed it by running the agent with `cwd = sandbox`, and live runs verify the fix. Details: [ADR 0002](docs/decisions/0002-core-agent-and-sandbox.md).
- More: [`docs/research.md`](docs/research.md).

## Technical decisions
| Decision | Why |
|---|---|
| Electron + React + TypeScript (electron-vite) | Node in the main process runs the MCP SDK and stdio servers directly. A transparent, always-on-top island window is easy. Shared with Task 02. |
| `mcp-core` as a UI-agnostic package | The dashboard, the island and Task 02's voice shell all consume the same event contract. |
| Claude Agent SDK + Claude Code login | No API key to manage. Streaming, MCP wiring and a permission hook out of the box. |
| MCP-only tool set (`tools: []`, `strictMcpConfig`, `settingSources: []`) | The assistant can only act through the connected applications, so its behavior doesn't depend on the user's personal setup. |
| Separate discovery connections | The tools list, health and manual "try it" work even when no run is active. The cost is a second process per stdio server during runs. |
| Per-server approval policy using MCP annotations | Read-only actions run without friction, and changes need consent. "Allow for this session" avoids repeated prompts. |
| `servers.json` + `${VAR}` substitution + `gh auth token` | Adding an app is a data change, and no secret is written to disk. |
| Own Reports server | It meets the "independently developed server" requirement, and it makes a natural *destination* for cross-app workflows (any source → structured .md/.docx). |
| JSONL action log | Append-only and crash-safe. Unfinished actions from a crash are shown as cancelled on restart. |

Decision records: [`docs/decisions/`](docs/decisions/).

## UI/UX decisions
- **Always know what's happening.** A status line shows *Ready / Thinking… / Running filesystem: write_file / Waiting for your approval / error*. The island glyph mirrors it: a soft dot, a pulse, a spinning ring, blinking amber, red.
- **Control before automation.** Approval cards show the application, the tool, a plain-language reason ("This action changes data") and the exact arguments. *Allow* is the primary button. *Deny* is always available. *Stop* (or `Esc`) cancels a run at any time, including while it waits for approval.
- **Trust through transparency.** Every assistant message has chips for the tool calls behind it, and clicking a chip opens that action in the activity timeline: arguments, result, duration, and "auto-allowed" vs. "approved by you". Files the assistant creates get an *Open* link, limited to the sandbox.
- **Errors you can act on.** Connection failures become plain messages (for example "Command not found: uvx", "Authentication failed (401). Check the token…"). Tool failures show the server's own message, and the assistant explains them instead of inventing results.
- **Two surfaces, one conversation.** The dashboard is for management and inspection. The island is for quick requests without switching windows. The transcript lives in the main process, so both always match. If an approval is needed while the dashboard is hidden, the island expands by itself.
- **Accessibility.** Full keyboard use (Enter/Shift+Enter, Esc), focus rings, aria-live status, light and dark themes, readable contrast.

## Testing and verification
| What | How | Result |
|---|---|---|
| Core unit tests: config, variables, policy, action log, agent loop with a simulated SDK (auto/approve/deny/session-allow/fail/cancel/resume/login error) | `npm test` | 29 passed |
| Core integration: real filesystem + reports servers over stdio; Hub add/edit/disable/remove persisted to a registry | `npm test` | 12 passed |
| Reports server: tools, annotations, md+docx, overwrite guard, path traversal, list/read/append/delete | `npm test` | 7 passed |
| Live end-to-end (real Claude + real servers) | `live-smoke.mjs` | See [`docs/testing.md`](docs/testing.md) |
| Real app UI, self-driving | `MCPHUB_SMOKE=1` | 0 renderer errors, 8 screenshots, run ok |

Verified live cross-application workflows:
1. **FreeCAD → Reports**: plate created in FreeCAD, design state read back, then `freecad-plate-report.md/.docx` written. [Evidence](docs/evidence/freecad-plate-report.md).
2. **GitHub → Reports**: newest repository, its commits and files, then a report. [Evidence](docs/evidence/github-latest-repo.md).
3. **Filesystem → Reports**: sample notes and CSV read, then a structured sprint summary. [Evidence](docs/evidence/sprint-14-summary.md).
4. **Error handling**: FreeCAD went down mid-run. The tool failed, the assistant retried once with `ping`, then explained the problem and refused to invent data. A denied write: the assistant did not retry and said nothing was written.

Full log: [`docs/testing.md`](docs/testing.md).

## External software, libraries and services
| Name | Version | Role | Own work vs external |
|---|---|---|---|
| Electron | 45.4 | Desktop shell | External |
| electron-vite, Vite | 6.0, 8.3 | Build | External |
| React, react-dom | 19.3 | UI | External |
| react-markdown, remark-gfm | 10.1, 4.0 | Markdown rendering in chat | External |
| @modelcontextprotocol/sdk | 1.32 | MCP client (core) and server (reports) | External |
| @anthropic-ai/claude-agent-sdk | 0.3.331 | Agent loop via the Claude Code CLI | External |
| Claude Code CLI / Claude (Anthropic) | 2.1 | LLM and tool selection (user's login) | External service |
| @modelcontextprotocol/server-filesystem | 2.4.0 | Filesystem MCP server | External |
| GitHub MCP server (remote) | — | GitHub tools | External service |
| GitHub CLI (`gh`) | — | Token source | External |
| docx | 9.16 | Word file generation (reports server) | External |
| zod | 4.6 | Schema validation | External |
| vitest, TypeScript | 5.1, 5.9 | Tests, types | External |
| FreeCAD 1.1 + `uv` | — | CAD application, Python runner | External |
| **mcp-core** (`packages/core`) | — | Registry, discovery, agent runner, approvals, action log, event contract | **Own** |
| **Reports MCP server** (`packages/reports-server`) | — | Markdown/DOCX report tools | **Own** (built by a Claude Code sub-agent from the author's spec, reviewed and fixed by the author) |
| **Electron app** (`app/`) | — | Main process, IPC, smoke mode, dashboard + island UI | **Own** (renderer built by a Claude Code sub-agent from the author's spec, verified with screenshots) |
| **FreeCAD MCP server + addon** | — | From Task 01 | **Own** (Task 01) |

**AI-assisted development (disclosed):** built with Claude Code. The author wrote the architecture, the core, the main process and the specs. Two sub-agents implemented the reports server and the renderer from those specs. Everything was then integrated, reviewed, tested live and fixed (for example the filesystem roots sandbox issue and filename normalization).

## Limitations and incomplete functionality
- **Packaging**: runs from source (`npm run dev`). No installer yet: the Agent SDK's native binary would need unpacking from the asar archive.
- **OAuth MCP servers** (interactive browser login) aren't supported yet. Token/header auth is.
- **FreeCAD**: during early live runs FreeCAD 1.1 closed twice right after `create_plate`. Three later runs, including concurrent clients, couldn't reproduce it. When it happens, the app reports it cleanly ("FreeCAD is not reachable…").
- **Two connections per stdio server during a run** (discovery + agent). Harmless for the tested servers, but servers that allow only one client would need a shared connection.
- The island window is resized instantly; only the pill's contents animate.
- "Try it" in the Tools tab uses a JSON editor pre-filled from the schema, not a generated form.
- No per-tool policy overrides yet (policy is per server).
- Each run costs Claude usage (about $0.03–0.33 per request in testing, shown in the header).

## Next steps
1. Package with electron-builder (unpack the Agent SDK binary) and add a tray icon.
2. OAuth support for remote MCP servers (the MCP SDK has the auth flow; it needs a browser callback window).
3. Per-tool policies and an "always allow this tool" rule stored in the registry.
4. Share a single MCP connection between discovery and the agent (in-process SDK MCP proxy).
5. Voice (Task 02) on the same core: STT and TTS on top of the existing `state` events, and barge-in through `cancel()`.
6. A curated catalog in *Add application* (Notion, Slack, Postgres …) with one-click templates.
