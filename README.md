# Task 3 — Multi-Application MCP Integration ("MCP Hub")

> Status: **Working.** All required functionality is implemented and verified live with 4 MCP servers (see [Testing](#testing-and-verification)).

MCP Hub is a desktop AI assistant (Electron + React) that operates several real applications through the **Model Context Protocol**. You type a request. Claude picks tools from the connected applications and runs them, and you watch every action and approve anything that changes data. One window, three pages:

- **Assistant**: the conversation, approval *work orders* (Allow / Allow for this conversation / Deny), a model picker (Opus / Sonnet / Haiku / Claude Code default), and a live **"This run"** trace that shows each step and which application it ran in.
- **Activity**: every tool call ever made, filterable (needs you / failed / writes / per application), with arguments, result and an *Open file* button.
- **Tools**: every tool of every application, its read/write/delete kind, the per-application approval policy, an on/off switch, and a generated form to run any tool by hand.

Plus a sidebar with your **conversations** (grouped by day, renamable, deletable with Undo), a one-line application health button, and a `Ctrl+K` command menu. Applications are added and managed on the Tools page. The sidebar and the side panel can be hidden and resized.

| Connected application | Transport | Tools | Origin |
|---|---|---|---|
| **Filesystem** (sandboxed to `demo/sandbox`) | stdio | 16 | Official server `@modelcontextprotocol/server-filesystem` |
| **GitHub** | Streamable HTTP (`api.githubcopilot.com/mcp/`) | 46 | Official GitHub MCP server (remote) |
| **Reports**: Markdown + Word reports | stdio | 6 | **Own server, built in this task** (`packages/reports-server`) |
| **FreeCAD**: parametric CAD | stdio (Python, `uv`) | 22 | **Own server from Task 01** (`../01-freecad-mcp`) |

![Dashboard after a cross-application run](docs/screenshots/dashboard-04-done.png)

## Demo
- Video: [`demo/demo.mp4`](demo/demo.mp4) (2 min 40 s, captions, no audio). It is a screen recording of the real app with real Claude (Haiku, low effort) and real servers, driven by [`demo/record_video.mjs`](demo/record_video.mjs) (Playwright for Electron + ffmpeg `gdigrab`). It shows the connected applications, tool discovery, a GitHub → reports workflow with an approval work order, a failed filesystem call and how the assistant recovers, the Activity log, and adding an application by pasting a config. Recorded actions: `github.get_me` and `github.search_repositories` (auto-allowed reads), `reports.create_report` (allowed by the user), `filesystem.read_text_file` (failed: file does not exist), `filesystem.search_files`. To re-record: `npm run build`, set `"yolo": false` in `data/settings.json`, then `node demo/record_video.mjs <repo-root> <output-dir>` with the `playwright` npm package installed.
- Demo script with the exact prompts: [`demo/demo-script.md`](demo/demo-script.md).
- Screenshots of a real run, captured by the app's self-driving smoke mode: [`docs/screenshots/`](docs/screenshots/). They show the ready, working, approval and done states, the model menu, Activity, Tools, the Add application dialog and the command menu.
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
npm test                   # 58 unit + integration tests (core + reports server)
npm run typecheck
node packages/core/scripts/live-smoke.mjs "your prompt" [--approve-all]   # headless end-to-end run (real Claude, real servers)
$env:MCPHUB_SMOKE=1; $env:MCPHUB_SMOKE_PROMPT="..."; npx electron app   # self-driving UI run + screenshots (after npm run build)
```

## How it works
```
 ┌──────────── Electron main (Node) ─────────────┐        ┌──── renderer (React, sandboxed) ────┐
 │ mcp-core  Hub                                  │  IPC   │ Sidebar: conversations + health     │
 │  ├ ServerManager ─ MCP client per server ──────┼─ tool  │ Assistant: chat · approvals ·       │
 │  │   (discovery, health, manual calls)         │  list  │   model picker · run trace          │
 │  ├ AgentRunner ─ Claude Agent SDK ─ Claude Code│ events │ Activity · Tools · Ctrl+K menu      │
 │  │   canUseTool → approval policy ─────────────┼───────▶│                                     │
 │  └ ActionLog (data/actions.jsonl)              │◀───────┤ commands: send/stop/approve/deny/…  │
 └───────────────┬────────────────────────────────┘        └─────────────────────────────────────┘
                 │ stdio / HTTP (MCP)
   Filesystem · GitHub · Reports (own) · FreeCAD (own, Task 01)
```
1. **Configuration**: `config/servers.json` lists the servers. `${VAR}` placeholders are filled from `.env`, the environment, or `gh auth token`.
2. **Discovery**: `ServerManager` connects to every enabled server with the official MCP TypeScript SDK and lists its tools (paginated). It classifies each tool as read-only or data-changing from MCP annotations, falling back to a name heuristic marked "guessed" in the UI. It also reports connection errors in plain language.
3. **Agent loop**: `AgentRunner` sends the request to Claude via the **Claude Agent SDK**, which drives the user's logged-in Claude Code. Only MCP tools are allowed (`tools: []`); there is no shell and no file editing. The user's personal Claude Code settings, plugins and MCP servers are ignored, so runs are reproducible.
4. **Control**: every tool call passes through `canUseTool`. The server's policy (*Ask for writes* / *Always ask* / *Never ask*) decides whether it runs automatically or waits for **Allow / Allow for this conversation / Deny**. A denial goes back to Claude, which continues without that action.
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
| Electron + React + TypeScript (electron-vite) | Node in the main process runs the MCP SDK and stdio servers directly. Shared with Task 02. |
| `mcp-core` as a UI-agnostic package | The desktop UI and Task 02's voice shell consume the same event contract. |
| Model chosen per run | `AgentRunner.model` is read at the start of each run, so switching model keeps the conversation (SDK `resume`). The choice is saved in `data/settings.json`. |
| Base UI + Sonner + cmdk + NumberFlow (Emil Kowalski's curated list) | Accessible dialogs, menus, toggles and focus handling instead of hand-built ones. Effect-heavy kits (Magic UI, Aceternity) were rejected on purpose. See [`docs/research.md`](docs/research.md). |
| Claude Agent SDK + Claude Code login | No API key to manage. Streaming, MCP wiring and a permission hook out of the box. |
| MCP-only tool set (`tools: []`, `strictMcpConfig`, `settingSources: []`) | The assistant can only act through the connected applications, so its behavior doesn't depend on the user's personal setup. |
| Separate discovery connections | The tools list, health and manual "try it" work even when no run is active. The cost is a second process per stdio server during runs. |
| Per-server approval policy using MCP annotations | Read-only actions run without friction, and changes need consent. "Allow for this session" avoids repeated prompts. |
| `servers.json` + `${VAR}` substitution + `gh auth token` | Adding an app is a data change, and no secret is written to disk. |
| Own Reports server | It meets the "independently developed server" requirement, and it makes a natural *destination* for cross-app workflows (any source → structured .md/.docx). |
| JSONL action log | Append-only and crash-safe. Unfinished actions from a crash are shown as cancelled on restart. |

Decision records: [`docs/decisions/`](docs/decisions/).

## UI/UX decisions
The layout was designed first in Vellum (boards exported to [`docs/design/`](docs/design/): Assistant mid-approval, Activity, Tools, Add application, light theme, empty state and the model menu), then built to match. The visual direction came from an **unslop** pass ([heydamir/unslop](https://github.com/heydamir/unslop), CC BY 4.0): audit the old UI, pick a direction, then fix spacing, color, icons, copy, type, layout, details and motion in that order.

- **Direction.** *Watchful, exact, a little warm*: a workshop control desk and its logbook. Graphite neutrals, **one** accent (signal amber) kept for the things that need you, Geist + Geist Mono, sentence case, weights 400/500, a 4px grid, hairline borders, no glows or gradients.
- **Signature detail.** Every application has a small mono tag (`fs`, `gh`, `rp`, `fc`) used everywhere it appears: sidebar, chips, trace, activity, tools. It makes cross-app workflows readable at a glance (fs → rp).
- **Always know what's happening.** The header shows *Ready · 4 of 4 applications connected / Thinking / Running filesystem: write_file / Waiting for your approval / Stopped: …*. The **This run** column lists each step live, with its app, timing and how it was allowed; elapsed time and cost update with NumberFlow.
- **Control before automation.** An approval is a *work order*: which app wants to run which tool, its kind (read, write or delete, or "guessed from the name"), the reason, and the arguments as readable rows. *Allow* is focused so Enter approves (`Shift+Enter` allows the tool for the conversation). **Edit arguments** (`E`) lets you change what Claude proposed before it runs; the action is then marked "edited" and Activity shows both versions. **Deny** (`D`) takes an optional reason that is passed back to Claude, so it can change course instead of guessing. *Stop* (or `Esc`) cancels at any time, including while waiting. After a decision the card folds away and a one-line receipt ("rp create_report · Allowed by you · 2.3s") stays in the conversation. A pending approval brings the Assistant page forward, and the taskbar button flashes when the window is in the background.
- **Trust through transparency.** Under each answer a collapsible tool tree ("Used 4 tools in Filesystem → Reports") lists every call with its app tag; expanding a row shows the arguments, how it was allowed, and the result. It stays open while the run is live and folds away when it settles. The run trace links each step to the exact action in Activity (arguments, result, duration, "auto-allowed" vs "approved by you"). Files the assistant created get an *Open* button, limited to the sandbox and reports folders.
- **Errors you can act on.** Connection failures become plain messages (for example "Command not found: uvx", "Authentication failed (401). Check the token…"). Tool failures show the server's own message, and the assistant explains them instead of inventing results.
- **YOLO mode and effort.** The composer toolbar has the model picker, an **Effort** picker (Low to Max, or the model's default; sent to the Agent SDK as `effort`) and a **YOLO** toggle. YOLO is one click on, one click off, with no confirmation: every call that would wait for approval runs at once and anything already waiting is allowed. It stays visible: an amber badge in the sidebar (click to turn off), an amber composer border and a note in the run panel. Actions are logged as "Auto-allowed (YOLO)", and disabled applications stay off. The choice is saved in `data/settings.json` (YOLO is always off in the smoke run).
- **Never lose input, never wait to type.** The composer stays editable during a run: `Enter` queues the next request, shown as a chip (edit or remove it), and it is sent when the run ends (after *Stop* it returns to the composer instead). `↑` recalls earlier prompts. The draft, current page, Activity filters and last Try-it values survive a reload.
- **Sending and live status.** Enter makes the message **travel up from the composer** to its place with spring physics (closed-form damped spring sampled into compositor keyframes, a small overshoot, about 450 ms; no animation library). The bubble exists at once, without waiting for the main process. While the assistant works, the chat itself shows what is happening: "Thinking" with a seconds counter from the moment of sending, "Running filesystem: read_file" while a tool runs, and the open tool tree from the first tool call (it used to appear only with the first answer text). The model's **reasoning summary** is requested and shown as a collapsible *Reasoning* block (open and streaming while it thinks, "Thought for 4s" when it streamed, plain "Reasoning" when it arrived whole). The status line under the page title is gone; screen readers still get it through a live region. Under reduced motion the bubble does not travel. Plan: [`docs/design/send-and-live-status-plan.md`](docs/design/send-and-live-status-plan.md).
- **Conversations.** Every conversation is saved (`data/sessions/`, git-ignored) and listed in the sidebar under Today / Yesterday / Previous 7 days / Older. Opening one restores the messages and resumes Claude's own session, so follow-ups keep their context. Rename (`F2`), delete (`Del`, with Undo), arrow keys to move, and all of them in `Ctrl+K`. A new conversation is only listed once you send its first message. Switching is blocked during a run. The run panel follows the open conversation.
- **Hide, show and resize panels.** `Ctrl+B` hides the sidebar, `Ctrl+\` hides the side panel (run trace, action details, Try-it), `Ctrl+.` is focus mode (both away, again to bring both back). Buttons for the same sit in the sidebar header and at the ends of every page header. Panels slide 180 ms, keep their text laid out while closing, leave the tab order when hidden, and can be dragged to any width (double-click or `Home` resets). Everything is remembered; the side panel starts closed only in narrow windows until you choose. Plan: [`docs/design/layout-and-sessions-plan.md`](docs/design/layout-and-sessions-plan.md).
- **Fewer steps for common moves.** Copy an answer, Edit or Retry the last request, "Ask Claude to try again" after a failed step, *Run again* (opens the tool in Tools with the same arguments) and *Ask about this* from any action. Applications are added and managed on the Tools page (header button, menu on each application); the sidebar keeps a status line that turns red when one fails. Drop a file anywhere: it is copied into `sandbox/inbox/` and its path goes into the message. Paste a server config (ours or the `mcpServers` shape other clients use) anywhere to add an application. Disable and Remove have **Undo** in the toast.
- **Motion that explains.** Every animation marks a change of state: the work order rises in and folds away, a finished step settles, a row opened from the trace flashes once, the side panel slides in 8 px, pages cross-fade in 120 ms (View Transitions) while the sidebar stays still. Three durations (120/180/240 ms), ease-out to enter and a shorter ease-in to leave. The only loop is the spinner of work that is running. Under *reduced motion*, movement is removed but short fades stay. Plan: [`docs/design/interaction-plan.md`](docs/design/interaction-plan.md).
- **In the background.** An approval or a finished long run (5 s or more) shows an OS notification when the window is not focused; clicking it brings the window back.
- **Progressive disclosure.** Activity and Tools are their own pages instead of crowding the chat. The detail of an action or a tool opens in a side panel only when selected. `Ctrl+K` reaches every page, example prompt, model, reconnect and tool.
- **Accessibility.** Base UI primitives handle focus trapping, roles and keyboard navigation in dialogs, menus and toggles. Full keyboard use: `Ctrl+1/2/3` pages, `Ctrl+N` new conversation, `Ctrl+K` commands, `?` the shortcuts sheet, `↑ ↓`/`J K` and `/` in Activity and Tools, `Ctrl+Enter` to run a tool, `End` to jump to new output. Page changes move focus to the page heading so screen readers announce them. Visible focus rings, aria-live status, light and dark themes, reduced-motion support.
- **Removed: the floating island.** An always-on-top second window duplicated the chat and competed with the main window for approvals. One window with clear pages is simpler to understand and to demo.

## Testing and verification
| What | How | Result |
|---|---|---|
| Core unit tests: config, variables, policy, action log, agent loop with a simulated SDK (auto/approve/deny/session-allow/fail/cancel/resume/model switch/edited arguments/deny reason/YOLO/effort/resume session/reasoning events/login error) | `npm test` | 39 passed |
| Core integration: real filesystem + reports servers over stdio; Hub add/edit/disable/remove persisted to a registry | `npm test` | 12 passed |
| Reports server: tools, annotations, md+docx, overwrite guard, path traversal, list/read/append/delete | `npm test` | 7 passed |
| Live end-to-end (real Claude + real servers) | `live-smoke.mjs` | See [`docs/testing.md`](docs/testing.md) |
| Real app UI, self-driving: runs a prompt, queues a message mid-run, opens the argument editor and approves with a real `Enter` key press, then tours every page, dialog and shortcut (Ctrl+2, `?`, app filter, receipt → Activity, paste a config) | `MCPHUB_SMOKE=1` | 0 renderer errors, 30 screenshots (including four frames of the send animation), two conversations created and switched, panels toggled by keyboard, run ok, approved by keyboard; effort `low` accepted; YOLO write ran with 0 prompts and was logged `yolo` |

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
| Base UI (`@base-ui/react`) | 1.9 | Accessible dialog, alert dialog, menu, toggle group, radio, switch, tooltip | External |
| Sonner, cmdk, NumberFlow | 2.0, 1.1, 0.6 | Toasts, `Ctrl+K` command menu, animated numbers | External |
| Tailwind CSS v4 (utilities only), tailwind-merge | 4.3, 3.7 | Styling for shadcn-style components in `components/ui` | External |
| `ai-thinking-and-tool-calls` component | — | Tool-call tree under each answer (rail, expandable rows with arguments and results) | External (shadcn-style community component; copied, with its lost `
` escapes restored and a patch to show rows that arrive live) |
| react-virtuoso, clsx, lucide-react | 4.18, 2.1, 1.70 | Virtualized activity table, class names, icons | External |
| Geist, Geist Mono (`@fontsource-variable`) | 5.3 | Typefaces, bundled locally | External (OFL) |
| Vellum | — | Design tool: layout designed before coding | External tool |
| unslop skill (heydamir) | — | UI audit and redesign method | External (CC BY 4.0) |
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
| **Electron app** (`app/`) | — | Main process, IPC, settings, smoke mode, UI | **Own** (first renderer by a Claude Code sub-agent; the redesigned renderer by Claude Code from the author's Vellum design, verified with screenshots) |
| **FreeCAD MCP server + addon** | — | From Task 01 | **Own** (Task 01) |

**AI-assisted development (disclosed):** built with Claude Code. The author wrote the architecture, the core, the main process and the specs. Two sub-agents implemented the reports server and the renderer from those specs. Everything was then integrated, reviewed, tested live and fixed (for example the filesystem roots sandbox issue and filename normalization).

## Limitations and incomplete functionality
- **Packaging**: runs from source (`npm run dev`). No installer yet: the Agent SDK's native binary would need unpacking from the asar archive.
- **OAuth MCP servers** (interactive browser login) aren't supported yet. Token/header auth is.
- **FreeCAD**: during early live runs FreeCAD 1.1 closed twice right after `create_plate`. Three later runs, including concurrent clients, couldn't reproduce it. When it happens, the app reports it cleanly ("FreeCAD is not reachable…").
- **Two connections per stdio server during a run** (discovery + agent). Harmless for the tested servers, but servers that allow only one client would need a shared connection.
- The *Try it* form is generated for simple fields (text, number, boolean, enum); nested objects and arrays are typed as JSON.
- Manual tool runs from Tools skip the approval prompt (the user is the one clicking Run).
- One run at a time: switching or starting a conversation waits until the current run finishes or is stopped. Conversations are stored locally in `data/sessions/` (one JSON file each) and are not synced or searchable yet.
- No per-tool policy overrides yet (policy is per server).
- Each run costs Claude usage (about $0.03–0.36 per request in testing, shown in the run trace). Haiku is cheaper for simple lookups.

## Next steps
1. Package with electron-builder (unpack the Agent SDK binary) and add a tray icon.
2. OAuth support for remote MCP servers (the MCP SDK has the auth flow; it needs a browser callback window).
3. Per-tool policies and an "always allow this tool" rule stored in the registry.
4. Share a single MCP connection between discovery and the agent (in-process SDK MCP proxy).
5. Voice (Task 02) on the same core: STT and TTS on top of the existing `state` events, and barge-in through `cancel()`.
6. A curated catalog in *Add application* (Notion, Slack, Postgres …) with one-click templates.
