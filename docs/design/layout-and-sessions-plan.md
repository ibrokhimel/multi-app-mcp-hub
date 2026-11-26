# Sessions and flexible layout plan (2026-11-25)

Feedback that drove this: no session list, the sidebar's application list is unnecessary, and every panel must be hideable.

## 1. Sessions (conversation history)
**Problem.** The app holds one conversation. "New conversation" throws the old one away.

**Design.**
- A session is `{ id, title, createdAt, updatedAt, sdkSessionId, messages, lastRun }`, stored one file per session in `data/sessions/<id>.json` (git-ignored with the rest of `data/`).
- The Claude side already persists its own conversation under `sdkSessionId`, so resuming an old session is `resume: sdkSessionId`. Nothing is replayed.
- A new conversation is a draft: no file until the first message is sent, so the list never fills with empty entries.
- Title = first line of the first request (60 chars). Rename is possible. A renamed title is never overwritten.
- Per-conversation approvals ("allow for this conversation") are reset when you switch, because they belong to a conversation.
- Switching is blocked while a run is going (one tooltip says why). New conversation is blocked the same way, as today.
- Delete has Undo (6 s): main keeps the deleted session in memory until the toast expires.
- Actions stay in one global log (Activity shows everything). The run panel is scoped to the open session.

**Surfaces.** Sidebar list grouped Today / Yesterday / Earlier, each row with a menu (Rename, Delete). Ctrl+K gets a "Conversations" group. `Ctrl+N` starts a new one. The session list is also keyboard reachable (arrow keys inside the list, Enter opens, F2 renames, Delete deletes).

## 2. Sidebar without the application list
- Applications are managed where their tools are: **Tools** gets an *Add application* button and a menu on each application (Reconnect, Edit, Remove). Enable and approval policy were already there.
- The sidebar keeps one compact **status button** ("4 of 4 connected", with a dot per application: green, amber while connecting, red when failed). Click opens Tools. A failed application shows up here at once, so health is not lost.
- Sidebar order: brand, New conversation, pages, conversations, status, search and shortcuts.

## 3. Panels you can show and hide
| Panel | Toggle | Key | Remembered |
|---|---|---|---|
| Sidebar | button in the sidebar header, and in the page header when hidden | `Ctrl B` | yes |
| Right panel (run trace, action details, Try-it) | button at the end of the page header | `Ctrl \` | yes |
| Focus mode (both hidden, then both restored) | Ctrl+K command | `Ctrl .` | yes |

- Both panels animate their width (180 ms) and keep their content laid out at full width while closing, so text does not reflow.
- Both can be **resized** by dragging their edge; double-click resets. Widths are remembered and clamped.
- The right panel opens by default only when the window is wide enough (1180 px or more). Once you choose, your choice wins.
- A pending approval is never hidden: it lives in the conversation, not in a panel.
- Hidden panels are removed from the tab order and the accessibility tree.

## Out of scope
Searching inside session content, pinning or folders for sessions, exporting a session, sharing a session between windows.

## Files
`packages/core` (`agent.ts`, `hub.ts`: resume a session), `app/src/main` (`sessions.ts`, `index.ts`, `transcript.ts`), `shared/api.ts`, `preload`, renderer (`Sidebar`, `ResizeHandle`, `PanelToggles`, pages, `CommandMenu`, `App`, styles).
