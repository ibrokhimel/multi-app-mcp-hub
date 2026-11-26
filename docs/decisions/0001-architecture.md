# ADR 0001 — Architecture and stack

Date: 2026-11-24 · Status: accepted

## Context
Task 3 needs an AI assistant that connects to 3+ MCP servers, shows their tools, runs real actions with user control, and supports adding servers. Task 02 (voice assistant + dynamic island) will reuse the same host logic. (Update 2026-11-25: this app no longer has its own island window; see the end of this record.)

## Decisions
| Area | Choice | Why |
|---|---|---|
| Desktop shell | Electron + React + TypeScript (electron-vite) | Node-native: MCP TS SDK and stdio servers run directly in the main process. Shared with Task 02. |
| LLM / agent loop | `@anthropic-ai/claude-agent-sdk` driving the user's logged-in Claude Code CLI | No API key to manage. SDK provides streaming events, MCP server wiring and a `canUseTool` hook for approvals. |
| Tool discovery for UI | Direct `@modelcontextprotocol/sdk` client per server | Dashboard can list tools/status even when no agent run is active; health checks and error states per server. |
| Repo layout | npm workspaces: `packages/core`, `packages/reports-server`, `app` | Core is UI-agnostic and consumable by Task 02 via `file:` dependency. |
| Server registry | `config/servers.json` with `${VAR}` substitution | Adding a server = adding an entry (or UI form). No code change. |
| Servers | Filesystem (official, sandboxed), GitHub (official remote server), Reports (own), FreeCAD (Task 01, later) | Mix of local stdio and remote HTTP transports; no paid accounts. |
| GitHub auth | Token from `gh auth token` at startup, `GITHUB_TOKEN` override | Nothing stored on disk. |
| Permissions | Per-server policy: `always` / `writes` / `never`; read-only tools (MCP `readOnlyHint`) auto-run under `writes` | Matches the brief's "appropriate user control". |

## Rejected alternatives
- **Tauri**: smaller binary, but MCP client would need a Node sidecar or the Rust SDK; too costly for a 5-day deadline.
- **`@modelcontextprotocol/server-github` (npm)**: archived and unmaintained; replaced by GitHub's official `github-mcp-server` (remote endpoint used here, no Docker needed).
- **Direct Anthropic API**: needs an API key; CLI login is already available.

## Core ↔ UI contract
See `packages/core/src/events.ts`. Events: `state`, `tool_call_started`, `tool_call_finished`, `approval_required`, `message`; commands `approve(id)`, `deny(id)`, `cancel()`.

## Update 2026-11-25: one window, redesigned UI
- **Removed the floating island window.** It duplicated the chat, and an approval could appear in two places. The app is now one window with three pages (Assistant, Activity, Tools). When an approval arrives, the Assistant page comes forward and the taskbar button flashes if the window is in the background. The island idea stays with Task 02.
- **UI primitives**: Base UI (dialogs, menus, toggles, radio, switch, tooltip), Sonner (toasts), cmdk (`Ctrl+K`), NumberFlow (timers and cost), react-virtuoso (activity table). Chosen from Emil Kowalski's curated `pick-ui-library` list, so focus handling and accessibility are not hand-built.
- **Model per run**: `AgentRunner.model` is read at the start of each run and can change between runs, so the user can switch models without losing the conversation. The choice is saved in `data/settings.json` and wins over `CLAUDE_MODEL`.
