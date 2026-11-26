# Testing and verification log

Environment: Windows 11 Pro, Node 26.13, Claude Code 2.1.331, FreeCAD 1.1.4, Electron 45.4.
Dates: 2026-11-24 to 2026-11-25.

## Automated tests (`npm test`)
| Suite | File | Tests |
|---|---|---|
| Config, variables, registry | `packages/core/src/config.test.ts` | 9 |
| Approval policy, tool classification, action log | `packages/core/src/policy.test.ts` | 12 |
| Agent loop with simulated SDK stream | `packages/core/src/agent.test.ts` | 18 |
| ServerManager against real stdio servers | `packages/core/src/servers.int.test.ts` | 4 |
| Hub server management (add/edit/disable/remove, manual calls) | `packages/core/src/hub.int.test.ts` | 8 |
| Reports MCP server (in-memory transport) | `packages/reports-server/src/server.test.ts` | 7 |
| **Total** | | **58 passed** (core 51 + reports 7) |

The agent tests simulate the Agent SDK message stream, including calls into `canUseTool`. They cover:
- automatic run of read-only tools
- approval of a write
- denial, which must not be overwritten by the following tool_result
- "allow for this session"
- tool failure
- cancel while waiting for approval
- a second request while busy, which is rejected
- session resume on follow-up
- switching the model between runs while keeping the session
- approving with edited arguments: the SDK gets `updatedInput`, the log keeps both versions; unchanged edits are not marked
- YOLO mode: write tools run without a prompt and are logged `yolo`; switching it on allows what is already waiting
- the effort level reaches the SDK only when one is set
- reasoning: streamed `thinking` events (cumulative text, block counter) and reasoning that arrives whole in the final message; the SDK is asked for the summary
- resuming a stored session: the SDK gets that `resume` id, per-conversation approvals are forgotten
- denying with a reason: Claude's tool result carries the reason, the log keeps it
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
Latest run, after the redesign (2026-11-25):
- 4/4 servers connected: filesystem 16 tools, github 46, reports 6, freecad 22.
- Run ok in 20.6 s, $0.08.
- Actions: 3 filesystem reads auto-allowed. `reports.create_report` was approved through the work-order card.
- After the run, smoke mode clicks through the real UI (model menu, Activity, Tools with a tool selected, Add application, `Ctrl+K`).
- **0 renderer console errors.** 9 screenshots in `docs/screenshots/`:
  - `dashboard-01-ready`: sidebar with app tags and health, empty state with example prompts
  - `dashboard-02-working`: status "Running …", This run trace filling
  - `dashboard-03-approval`: work order with app tag, tool, kind, reason, arguments; trace step "Waiting for you"
  - `dashboard-04-done`: answer with a Markdown table, tool chips, trace with timings and cost
  - `dashboard-05-model-menu` to `dashboard-09-command-menu`: model picker, Activity with detail panel, Tools with the Try form, Add application dialog, command menu

An earlier run in the same mode (before the redesign) caught a real error path: `create_report` failed because `smoke-files.md` already existed. The step turned red with the server's message, and the assistant read the existing report instead of overwriting it.

## Manual checks
- Server card error state: the hub integration test covers a missing `${SOME_MISSING_TOKEN}` (status `error` with the message). A broken command gives "Command not found".
- Path traversal in reports (`../../secret.md`): rejected, and the action is logged as failed.
- Opening files from the activity panel is restricted to the sandbox and reports folders (main-process check).

## Interaction pass (2026-11-25)
Self-driving smoke run after the interaction and motion pass (`docs/design/interaction-plan.md`):
- Run ok in 12.8 s. 0 renderer console errors. 15 screenshots.
- **Approved by keyboard**: the smoke driver pressed `E` (argument editor opened, `13-approval-edit`), `Esc` (back to Claude's arguments), then sent a real `Enter` key press to the window. `approvedBy: "keyboard"` in `data/smoke-result.json` confirms the focused *Allow* button handled it; there is a fallback that would have reported `"fallback"`.
- **Type ahead**: during the run the driver typed into the composer and pressed `Enter`. The queued chip appeared (`14-queued`), then was removed, so no second run started.
- **Tour**: `Ctrl+2` to Activity, the model menu, Tools with a tool selected, Add application, `Ctrl+K`, `?` shortcuts sheet (`10-shortcuts`), a click on Reports in the sidebar (`11-tools-filtered`, the Try panel clears a tool from another app), a receipt click that opens and flashes its action in Activity (`12-activity-from-receipt`), and a pasted Claude Desktop style `mcpServers` config that opened Add application with the JSON converted (`15-paste-config`).
- Bug found and fixed in this pass: after filtering Tools to one application, the Try panel still showed a tool from another application.

Not covered by the automated run, and still to be checked by hand: dropping a file (needs a real OS drag), OS notifications (skipped in smoke mode), the Undo toasts for Disable and Remove, prompt history with the arrow keys.

## YOLO, effort and narrow-window layout (2026-11-25)
- Found by hand: at 980 px wide `Ctrl K` wrapped onto two lines in the sidebar footer and the composer squeezed the text field to a few characters, leaving no room for more controls. Fixed: the composer is now text on top and a toolbar below (Model, Effort, YOLO, Send); key hints never wrap; below 1180 px and 1040 px the side columns get narrower. The window also never opens larger than the usable screen. Checked at 980x620 and 1320x860 with window captures.
- Smoke run: effort set to `low` before the run, accepted by the model, run ok in 23 s, 0 renderer errors, 19 screenshots (`16-effort-menu`, `17-yolo-on`, `18-yolo-done`).
- YOLO through the real UI: the driver clicked the YOLO button, sent a write request, and got `approvalPrompts: 0` with `create_report:yolo` in the log. It then turned YOLO off from the sidebar badge (`data/settings.json` shows `yolo: false`).

## Sessions and panels (2026-11-25)
Smoke run after adding conversations and hideable panels (smoke uses its own `data/sessions-smoke/`, emptied at start):
- Run ok, 0 renderer errors, 25 screenshots. The first conversation was saved; `New conversation` was clicked, a second prompt sent, and the list showed both (`21-sessions-list`, newest first). Clicking the older row reopened it with its own messages (`reopened` matched its first prompt, `22-switch-back`).
- Panels by keyboard: `Ctrl+B` gave sidebar `closed`, right panel `open` (`23-sidebar-hidden`); `Ctrl+B` again then `Ctrl+.` gave `closed/closed` (`24-focus-mode`); `Ctrl+.` restored `open/open` (`25-panels-back`).
- Found while testing: a smoke run started while the dev app was open (same Electron profile) was cancelled at 7 s and approvals did not appear. Stop the dev app before running the smoke test.

Not covered by the automated run, still to check by hand: drag-resizing the panels with the mouse, rename and delete with Undo, `F2` and `Del` in the list.

## Send animation and live status (2026-11-26)
Smoke run through the real UI (`docs/screenshots/dashboard-26-send-a` to `-d`, `02-working`, `22b-reasoning-open`):
- The driver typed into the composer and pressed Enter, then captured four frames. Frame a: the text is leaving the composer and the chat already shows "Thinking 0s". Frame b: the bubble is in mid-air between the composer and its place. Frames c and d: it has landed, the clone is gone and the real bubble is in place. 0 renderer errors.
- `02-working` shows the tool tree open in the chat with two tools (`Running 2 tools in Filesystem`) and the "Thinking 5s" row below it, before any answer text exists.
- The model accepted `thinking: { type: 'adaptive', display: 'summarized' }` together with effort `low` on Haiku. One turn of the run carried a reasoning summary; it arrived whole (no streamed deltas), so the block shows "Reasoning" without a duration. A first version showed "Thought for 8ms" for such a summary, which was wrong; durations are now shown only for reasoning that streamed in (and only from 1 s).
- Not verified here: the live streaming look of the reasoning block (a few lines, newest in view), because this run's model did not stream any. It follows the same code path as the unit-tested `thinking` events.

## Send animation fixes (2026-11-26)
The smoke driver now records the flying clone's position every frame and counts flights with a MutationObserver (`flightCheck` in `data/smoke-result.json`):
- `flights: 1` (before the fix the bubble flew twice), `liveStatusMounts: 1`, `clonesLeft: 0`, one user bubble, 0 renderer errors.
- Path (ms, x, y): `[6, 307, 689]`, `[77, 496, 689]`, `[137, 646, 689]` (sideways only), then `[152, 668, 670]`, `[228, 716, 354]`, `[302, 720, 134]` (rising), overshoot to y 72 at about 400 ms, settled at `[637, 716, 88]`, which equals the real bubble's position.
- Screenshots cannot show the flight: one capture takes longer than the whole 640 ms flight, so even the first frame shows the bubble landed. The per-frame path is the evidence.
- Unit tests: 58 passed.
