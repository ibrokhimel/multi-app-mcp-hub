# Testing and verification log

Environment: Windows 11 Pro, Node 26.13, Claude Code 2.1.331, FreeCAD 1.1.4, Electron 45.4.
Dates: 2026-11-24 to 2026-11-25.

## Automated tests (`npm test`)
| Suite | File | Tests |
|---|---|---|
| Config, variables, registry | `packages/core/src/config.test.ts` | 9 |
| Approval policy, tool classification, action log | `packages/core/src/policy.test.ts` | 12 |
| Agent loop with simulated SDK stream | `packages/core/src/agent.test.ts` | 8 |
| ServerManager against real stdio servers | `packages/core/src/servers.int.test.ts` | 4 |
| Hub server management (add/edit/disable/remove, manual calls) | `packages/core/src/hub.int.test.ts` | 8 |
| Reports MCP server (in-memory transport) | `packages/reports-server/src/server.test.ts` | 7 |
| **Total** | | **48 passed** (core 41 + reports 7) |

The agent tests simulate the Agent SDK message stream, including calls into `canUseTool`. They cover:
- automatic run of read-only tools
- approval of a write
- denial, which must not be overwritten by the following tool_result
- "allow for this session"
- tool failure
- cancel while waiting for approval
- a second request while busy, which is rejected
- session resume on follow-up
- the "not logged in" error mapping

## Live end-to-end runs (real Claude, real servers)
Tool: `node packages/core/scripts/live-smoke.mjs "<prompt>" [--approve-all]`

| # | Prompt (short) | Applications | Result |
|---|---|---|---|
| 1 | List the sandbox, ping reports, give my GitHub user name | Filesystem, Reports, GitHub | ✔ 4 parallel read-only calls, auto-allowed, correct answer. 20 s, $0.23 |
| 2 | Create notes.txt (approvals **denied**) | Filesystem | ✔ Approval requested for `write_file` and denied. The assistant did not retry and reported that nothing was written. **This run exposed the roots sandbox issue (see below).** |
| 3 | Same as #2, approvals allowed, after the fix | Filesystem | ✔ Allowed dir = `demo/sandbox`. File written and read back. |
| 4 | FreeCAD plate + design info + report | FreeCAD, Reports | ✖→✔ First two attempts: FreeCAD closed after `create_plate`. The tool error "FreeCAD is not reachable" was handled: the assistant retried `ping` once, explained the problem and did not invent data. Third attempt: ✔ `new_document`, `create_plate`, `get_design_state`, then `create_report`. 35 s, $0.09 |
| 5 | Newest GitHub repo, then a report | GitHub, Reports | ✔ search, commits, file tree, requirements, then `create_report`. 54 s, $0.16 |
| 6 | Sample notes + CSV, then a sprint summary report | Filesystem, Reports | ✔ `directory_tree`, `read_multiple_files`, then `create_report` with tables and computed averages. 48 s, $0.15 |

Outputs from runs 4–6: `docs/evidence/`.

### Finding: filesystem sandbox widened by MCP roots (fixed)
Run 2 showed `list_allowed_directories` returning the **project root** instead of `demo/sandbox`. The filesystem server replaces its CLI-given directories with the client's MCP roots, and Claude Code advertises its cwd as a root. Fix: the agent runs with `cwd = FS_SANDBOX_DIR`, and stdio paths in `servers.json` became absolute (`${PROJECT_ROOT}/…`). Run 3 verifies the fix. See ADR 0002.

### FreeCAD crash investigation
After the two failed attempts, I ran isolation tests:
- a single direct MCP client calling `new_document` → `create_plate`
- two concurrent `freecad-ai-mcp` processes, which mirrors the Hub's discovery + agent connections
- the full agent run again

All three passed, and FreeCAD stayed alive. The crash is intermittent and appears to be on the FreeCAD side. It is listed as a limitation.

## Real app UI (self-driving smoke mode)
```
npm run build
cd app; $env:MCPHUB_SMOKE=1; $env:MCPHUB_SMOKE_PROMPT="List the files in the sandbox samples folder, then create a short report called smoke-files listing them with one line about each."; npx electron .
```
Result (`data/smoke-result.json`):
- 4/4 servers connected: filesystem 16 tools, github 46, reports 6, freecad 22.
- Run ok in 27.9 s, $0.08.
- Actions: 3 filesystem reads auto-allowed. `reports.create_report` was approved through the UI approval flow.
- **0 renderer console errors.** 8 screenshots in `docs/screenshots/`:
  - `*-01-ready`: empty state, application cards, island pill
  - `*-02-working`: status "Running …", activity timeline filling
  - `*-03-approval`: approval card with tool, reason, arguments; island shows amber "Approval needed"
  - `*-04-done`: answer with a Markdown table, tool chips, activity with "auto-allowed" / "approved by you", last-run cost

## Manual checks
- Server card error state: the hub integration test covers a missing `${SOME_MISSING_TOKEN}` (status `error` with the message). A broken command gives "Command not found".
- Path traversal in reports (`../../secret.md`): rejected, and the action is logged as failed.
- Opening files from the activity panel is restricted to the sandbox and reports folders (main-process check).
