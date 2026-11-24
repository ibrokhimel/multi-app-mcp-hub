# ADR 0001 — Architecture and stack

Date: 2026-11-24 · Status: accepted

## Context
Task 3 needs an AI assistant that connects to 3+ MCP servers, shows their tools, runs real actions with user control, and supports adding servers. Task 02 (voice assistant + dynamic island) will reuse the same host logic.

## Decisions
| Area | Choice | Why |
|---|---|---|
| Desktop shell | Electron + React + TypeScript (electron-vite) | Node-native: MCP TS SDK and stdio servers run directly in the main process. Easy transparent, always-on-top island window. Shared with Task 02. |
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
