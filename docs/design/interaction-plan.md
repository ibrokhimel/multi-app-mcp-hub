# Interaction and motion plan (2026-11-25)

Plan written before building. It covers motion, interactions, keyboard use, flexibility and ease of use for the whole app.

**Status: built on 2026-11-25, all five phases.** Verified by unit tests (edited arguments, denial reason) and the self-driving smoke run (see `docs/testing.md`, "Interaction pass"). Changes from the plan:
- In Activity, moving the selection shows the detail at once, so `Enter` is not needed.
- After filtering Tools to one application, a selected tool from another application is cleared. This was a bug found in the smoke screenshots.

## Principles
1. **Motion explains a change of state, nothing else.** Something appeared, moved, finished or needs you. No decorative loops. The only looping animation is a spinner on work that is running right now.
2. **Three durations.** `--fast` 120 ms (hover, press, color), `--menu` 180 ms (menus, panels, toasts), `--enter` 240 ms (cards, dialogs). Ease-out on enter, a shorter ease-in on exit. Exits are faster than entries.
3. **Interruptible.** Anything that can toggle uses CSS transitions, not keyframes, so a reversal mid-way does not jump. Height uses `interpolate-size: allow-keywords` (Chromium 129+, Electron 45 has it), so `height: auto` animates without measuring.
4. **Reduced motion keeps meaning.** Under `prefers-reduced-motion`, transforms and height changes are dropped, but short opacity fades stay, so state changes are still visible. Today all motion is killed.
5. **Keyboard first, mouse equal.** Every action has a visible control. Frequent ones also get a shortcut, and the shortcut is shown next to the control (`Kbd`).
6. **Never lose the user's input.** Drafts, typed-ahead messages and form values survive page switches, runs and reloads.
7. **No new animation library.** CSS, Base UI's `data-starting-style` / `data-ending-style`, NumberFlow and the View Transitions API cover everything.

## Today's gaps (audit)
- The composer is disabled during a run. You cannot type the next request.
- No prompt history, no copy of an answer, no retry or edit of the last request.
- An approval can be allowed or denied, but its arguments cannot be changed and Claude is not told why it was denied.
- After a decision the work order disappears. The conversation keeps no visible record of it.
- If you scroll up while an answer streams, nothing tells you new content arrived below.
- Page switches are instant cuts. There are no shortcuts for pages. Focus is not moved.
- Activity and Tools tables are mouse-only. A step clicked in the run trace opens Activity without showing which row it is.
- Disable and remove have no undo. Pasting a server config only works inside the dialog.
- In the background the app only flashes the taskbar. There is no notification for approvals or finished runs.
- The reduced-motion rule removes all feedback, including fades.

## Phase 1: Assistant (the core loop)
| Feature | Interaction | Motion |
|---|---|---|
| Type ahead | The composer stays editable during a run. Enter while running **queues** one message. It shows as a chip above the composer ("Queued: …", × to cancel, click to edit) and sends when the run ends. | Chip slides up 8 px and fades in, 180 ms. |
| Prompt history | `↑` in an empty composer recalls earlier prompts, `↓` goes forward. The current draft is kept. | None. |
| Send ↔ Stop | One button slot. | Cross-fade with scale 0.92 → 1, 120 ms. |
| Approval keys | Inside the work order: `Enter` Allow, `Shift+Enter` Allow for this conversation, `D` Deny. Esc keeps its "stop run" meaning. Each button shows its key. | Order rises in (exists). On a decision it collapses its height and fades, 180 ms. |
| Edit before allow | "Edit arguments" turns the argument rows into a JSON editor with validation. Allow then runs the edited input. This uses the SDK's `updatedInput` in `canUseTool`. The action log records "edited by you". | Rows cross-fade to the editor, 120 ms. |
| Deny with a reason | "Deny" opens a one-line field ("Tell Claude why, optional"). Enter confirms. The reason goes back to Claude as the denial message, so it can change course. | Field expands under the footer with a height transition. |
| Decision receipt | The conversation keeps a one-line record in place of the card, for example `rp create_report · Allowed by you · 0.4s`. Clicking it opens the action in Activity. | Receipt fades in where the card collapsed. |
| Message actions | Hovering an answer shows Copy (Markdown). The last request also gets Edit (puts it back in the composer) and Retry (sends it again). Focus shows them too, not only hover. | Fade in, 120 ms. Copy icon turns into a check for 1.2 s. |
| Jump to latest | When you scroll up during streaming, a "New output ↓" pill appears above the composer. Click it or press `End` to jump down. | Pill slides up, 180 ms. Scroll is smooth unless reduced motion is on. |
| Failed step | A failed tool row in the answer offers "Ask Claude to try again", which prefills a short retry prompt. | None. |
| Focus | After a decision, focus returns to the composer. After a run, focus stays where it was. Today focus is pulled to the composer. | None. |
| Run trace | Step nodes change color with a transition. A finished step draws its check once (stroke 240 ms). The current app tag in the route is accented. | As listed. |

## Phase 2: Navigation and global control
- **Page shortcuts.** `Ctrl+1` Assistant, `Ctrl+2` Activity, `Ctrl+3` Tools, shown in the sidebar on hover/focus. `Ctrl+N` new conversation.
- **Page transition.** Use the View Transitions API (`document.startViewTransition` with `flushSync`): a 120 ms cross-fade of the main area. The sidebar stays fixed. It falls back to an instant switch when unsupported or under reduced motion.
- **Focus on page change.** Focus moves to the page heading (`tabIndex=-1`), so screen readers announce the page.
- **Shortcuts sheet.** `?` (outside text fields) or "Keyboard shortcuts" in `Ctrl+K` opens a dialog that lists every shortcut by page.
- **Command menu, more commands.** Enable or disable an app, change an app's approval policy, open the sandbox or reports folder, the recent actions (opens them in Activity), and copy the last answer. Each item shows its shortcut.
- **Remembered state.** The current page, the composer draft, the Activity filters and the last Try-it values per tool are kept in `localStorage`. This is a per-viewer convenience, wrapped in try/catch.

## Phase 3: Activity and Tools
- **Keyboard tables.** `↑`/`↓` (or `J`/`K`) move the selection in Activity and Tools, `Enter` opens the detail, `Esc` closes it, `/` focuses the search.
- **Arrival highlight.** Opening an action from the run trace or a chip scrolls its row into view. The row flashes accent-dim and fades over 800 ms. New rows that arrive live get the same flash, but weaker.
- **Detail panel.** It slides in 8 px with a fade, 180 ms. It gets new buttons:
  - **Run again** opens the tool in Tools with the same arguments filled in.
  - **Ask about this** prefills the composer with a question that refers to the action.
- **Try it.** `Ctrl+Enter` runs. Values are remembered per tool. The result has Copy. A write or delete tool shows a short "This changes data" note next to Run.
- **Sidebar apps.** Clicking an app opens Tools filtered to it. Its menu keeps Reconnect, Edit, Disable and Remove. A filter chip in Tools shows the active app and clears with one click.

## Phase 4: Applications and the OS
- **Paste anywhere.** Pasting an `mcpServers` JSON (outside text fields) opens Add application with the JSON tab filled in.
- **Drop a file.** Dropping a file on the window copies it into `sandbox/inbox/` (main process, size limit, no overwrite) and inserts its sandbox path into the composer. This makes "Read this file and create a report" one gesture.
- **Undo instead of confirm, where safe.** Disable an app: done at once, with an Undo toast for 6 s. Remove keeps its confirm dialog and also gets Undo (the config is kept in memory until the toast expires).
- **Connection states.** Connecting shows a spinner in the sidebar dot slot. Reconnect disables the menu item and shows progress. A failed app shows its error on hover and a Reconnect button inline.
- **Background notifications.** When the window is not focused, an Electron `Notification` is shown for "Approval needed: rp create_report" (clicking it focuses the window on the work order) and for "Done in 21s" or "Stopped: …". The taskbar flash stays.

## Phase 5: Motion pass and verification
- Motion tokens get an exit easing (`--ease-in`) and exit durations. The reduced-motion rule changes from "kill everything" to "no transforms, keep fades".
- Hover and press: buttons get a `scale(0.98)` press. Rows change background only. Focus rings appear without delay.
- Audit each animation against principle 1. Remove any that do not explain a state change.
- **Tests.**
  - Core unit tests for the edited arguments (`updatedInput` reaches the tool and the log) and the denial reason (reaches the SDK result).
  - The smoke tour grows: queue a message during the run, approve with the keyboard, open Activity from the trace, use `Ctrl+2`, open the shortcuts sheet.
  - Screenshots are saved to `docs/screenshots/`.
- **Docs.** README UI/UX section, demo script and testing log are updated.

## Not in this plan
- Several saved conversations with a history list. It needs transcript storage in main and is a separate feature.
- Resizable panes and a collapsible sidebar. The fixed widths work at the window sizes used.
- Sound.

## Files touched (expected)
- `packages/core/src/agent.ts`, `hub.ts`: approve with edited input, deny with a message.
- `app/src/main/index.ts`, `preload`, `shared/api.ts`: new IPC (approve with args, deny with reason, import a dropped file, notifications).
- Renderer:
  - `App.tsx`: shortcuts, view transitions, paste handler, drop handler
  - `pages/*`, `Sidebar`, `CommandMenu`
  - a new `ShortcutsDialog`
  - `lib/persist.ts`
  - `styles/app.css`, `styles/tokens.css`
