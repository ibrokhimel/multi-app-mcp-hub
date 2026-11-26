# Research notes

## MCP in one page
- **Roles**: a *host* (our Electron app) creates one *client* per *server*. A server exposes **tools** (model-invoked actions with a JSON-Schema input), **resources** (readable data) and **prompts**.
- **Transports**: `stdio` for a local child process speaking JSON-RPC over stdin/stdout (stdout is reserved for the protocol, so logs go to stderr). **Streamable HTTP** for remote servers, with auth via headers or OAuth. SSE is the deprecated older remote transport.
- **Tool annotations** (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) are hints for clients. We use them to decide when to ask the user. They are not a security boundary, so unknown tools default to "ask".
- **Roots**: a client can tell servers which directories it considers in scope. The reference filesystem server *replaces* its allowed directories with the client's roots. This mattered for our sandbox (ADR 0002).
- **Pagination**: `tools/list` can return `nextCursor`. Discovery follows it.

## Options considered for the agent loop
| Option | Pros | Cons | Verdict |
|---|---|---|---|
| Anthropic Messages API + own tool loop | Full control | API key; re-implement MCP↔tool plumbing, streaming, retries | Rejected |
| **Claude Agent SDK** | Uses the existing Claude Code login; native MCP config (stdio/http); `canUseTool` permission hook; partial streaming; `resume` for multi-turn | Spawns a CLI process per run; packaging needs the native binary unpacked | **Chosen** |
| `claude -p --mcp-config … --output-format stream-json` | No extra dependency | Permission prompts can't be answered interactively from our UI | Rejected |
| Local model (Ollama) | Free, offline | Weaker multi-step tool use, risky for a demo | Rejected |

## Choosing the servers
- **Filesystem**: official reference server. No account needed, good for "read this file" workflows. Sandboxed to `demo/sandbox`.
- **GitHub**: `@modelcontextprotocol/server-github` on npm is archived ("no security guarantees"). GitHub's maintained server is `github/github-mcp-server`. Its remote endpoint `https://api.githubcopilot.com/mcp/` accepts a PAT / `gh` OAuth token as a bearer token, so no Docker or local binary is needed.
- **Reports (own)**: a destination application that turns gathered data into Markdown and Word reports. It shows server design: annotations, output schema, input validation, safe file handling.
- **FreeCAD (own, Task 01)**: Python MCP server plus a FreeCAD addon over a local TCP bridge.

## Desktop shell
Electron vs. Tauri: Tauri is lighter, but the MCP TypeScript SDK and the Agent SDK are Node libraries, and Tauri would need a Node sidecar. Electron runs them in the main process. Security settings used: `contextIsolation`, `sandbox`, a typed preload bridge, a CSP, external links sent to the browser, and no navigation.

## UI libraries and design method (redesign, 2026-11-25)
Libraries reviewed: shadcn/ui, Base UI, Radix, Sonner, Vaul, cmdk, NumberFlow, Emil Kowalski's `pick-ui-library` list, Beautiful UI, RareUI, Magic UI, Aceternity UI, 21st.dev.

| Library | Verdict | Why |
|---|---|---|
| Base UI | **Used** | Unstyled, accessible primitives (dialog, alert dialog, menu, toggle group, radio, switch, tooltip). Styled with our own tokens. |
| Sonner | **Used** | Toasts with stacking, actions and accessible announcements. Replaced a hand-built toast list. |
| cmdk | **Used** | `Ctrl+K` menu: pages, example prompts, model switch, reconnect, jump to any tool. |
| NumberFlow | **Used** | Elapsed time, cost and counters change without re-rendering raw text. |
| react-virtuoso, clsx, lucide-react | **Used** | Long activity log, conditional classes, one icon set at one size and stroke. |
| shadcn/ui | Not used, patterns borrowed | Requires Tailwind; the app keeps plain CSS with tokens. Its component structure (dialog, command, menu) was a reference. |
| Radix | Not used | Base UI is the newer library from the same team and covers the same primitives. |
| Vaul | Not used | Drawers suit mobile; this is a desktop app. |
| Magic UI, Aceternity UI, RareUI, Beautiful UI, 21st.dev | Rejected | Mostly glow, beam, shimmer and gradient effects. These are what the unslop audit removes, and they would compete with the content. |

Design method:
- The layout was drawn first in **Vellum** (a canvas design tool with an MCP server). Six boards covered Assistant with an approval, Activity, Tools, Add application, the light theme and the empty state, plus the model menu.
- The visual direction came from the **unslop** skill (heydamir/unslop, CC BY 4.0).
- The audit of the old UI found these problems:
  - an indigo/violet accent on blue-tinted surfaces
  - uppercase tracked labels
  - 700-weight headings
  - looping pulse and blink animations
  - three equal-weight columns competing for attention
- The new direction is graphite with one amber accent, Geist with Geist Mono, and a mono app tag as the signature detail.

## Sources
- Model Context Protocol specification and TypeScript SDK docs (modelcontextprotocol.io)
- Claude Agent SDK TypeScript reference (Options, CanUseTool, McpServerConfig): read from the package's `sdk.d.ts`
- github/github-mcp-server README (remote server)
- modelcontextprotocol/servers: filesystem server README (roots behavior)
- base-ui.com docs (bundled in `@base-ui/react/docs`), sonner.emilkowal.ski, cmdk.paco.me, number-flow.barvian.me
- github.com/emilkowalski/skills (`pick-ui-library`), github.com/heydamir/unslop (`SKILL.md`, `references/tokens.md`)
