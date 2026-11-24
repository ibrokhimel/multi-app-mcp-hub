# ADR 0002 — Core agent loop, approvals and filesystem sandbox

Date: 2026-11-25 · Status: accepted

## Agent loop
`AgentRunner` calls the Claude Agent SDK `query()` with:
- `tools: []`: no built-in Claude Code tools (no Bash/Edit). Only MCP tools from enabled servers.
- `strictMcpConfig: true`, `settingSources: []`: the user's personal Claude Code settings, plugins and MCP servers are ignored, so the app's behavior is reproducible.
- `canUseTool`: every MCP call goes through our approval policy (`policy.ts`).
- `resume: sessionId`: follow-up requests keep the conversation context.
- `alwaysLoad: true` per server: tools are loaded up front, not deferred behind a tool-search step.

The SDK message stream is mapped to the core event contract (`events.ts`). Text deltas become `message` (partial). `tool_use` becomes `tool_call_started`. `tool_result` becomes `tool_call_finished`. `result` becomes `run_finished`.

## Approvals
Each server has a policy: `always`, `writes` (the default) or `never`. A tool counts as read-only when its MCP `readOnlyHint` annotation says so. Without an annotation, a name heuristic decides (`get_`, `list_`, `read_` …). Unknown tools always ask. "Allow for this session" remembers a `server/tool` pair until the user starts a new conversation. A denied call returns a deny message to Claude, which then continues without that action.

## Filesystem sandbox finding (security)
During live testing, `list_allowed_directories` reported the **project root** instead of `demo/sandbox`. Cause: `@modelcontextprotocol/server-filesystem` supports MCP *roots*. Claude Code advertises its working directory as the client root, and the server **replaces** its command-line allowed directories with the roots it receives.
Fix: the agent runs with `cwd = FS_SANDBOX_DIR`, so the advertised root is the sandbox itself. Verified live: allowed directory = `demo/sandbox`, and a write landed inside it.
Consequence: stdio server paths in `servers.json` must be absolute. Use `${PROJECT_ROOT}/...`.

## Dashboard discovery connections
The dashboard's `ServerManager` opens its own MCP client per server, separate from the agent's connections. These connections are used for the tool list, health status and manual "try a tool" calls. The cost is two processes per stdio server while a run is active. The benefit: the UI keeps working, and shows server errors, when no agent run is active.
