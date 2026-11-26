# Demo script (about 6 minutes)

Before you start: FreeCAD 1.1 is running with the AI Bridge addon (Task 01), `gh auth status` shows you are logged in, and `npm run dev` has started the app.

| # | Show | Do / say | Requirement covered |
|---|---|---|---|
| 1 | Sidebar, Tools page | "4 applications over 2 transports. Two of the servers are our own: Reports and FreeCAD." Open **Tools**, search "report", point at *Read only / Writes / Deletes* and the per-app approval switch. | Connect 3+ servers; discover capabilities; visibility of tools |
| 2 | Assistant, empty state | Click the example "Which applications are connected and what can they do?" | Show connected apps and actions |
| 3 | Chat + This run | *"List the files in the sandbox samples folder."* Reads run on their own, marked "Auto-allowed" in the run trace. | Tool selection; real execution; results |
| 4 | Approval work order | *"Read the sample files in the sandbox and create a structured report called sprint-14-summary with risks, action items and a ticket breakdown."* When the work order appears, explain the app tag, kind, reason and arguments. Press `E` to show that the arguments can be edited, `Esc` to go back, then `Enter` to allow. While it runs, type the next request and press `Enter` to show the queued chip. The receipt line stays in the conversation. Click the `create_report` chip, then **Open** in Activity. | User control; multi-app workflow (Filesystem → Reports) |
| 5 | Model picker + FreeCAD | Switch the model to Haiku in the composer, then back to Sonnet. *"In FreeCAD, create a 80x50x10 mm plate with a 6 mm hole in each corner 8 mm from the edges, then create a report called freecad-plate-report with its dimensions and volume."* Approve. Show FreeCAD updating and the route `fc → rp` in This run. | FreeCAD + document workflow; model choice |
| 6 | Deny + Stop | *"Delete the sprint-14-summary report."* Press `D`, type "keep it, list the reports instead", and press `Enter`. Claude gets the reason and changes course. Start another request and press **Stop** (or `Esc`). | Permissions; cancellation |
| 7 | Failure | Close FreeCAD and ask *"What is the current FreeCAD design?"* The step turns red in This run and Activity, and the assistant explains what went wrong. | Handle unsuccessful executions |
| 8 | Add application | Tools page → **Add application** (or paste a server's JSON anywhere) → Local command, or Paste JSON (for example an SQLite server via `uvx mcp-server-sqlite`). It connects and its tools appear in the sidebar and Tools. Toggle it off in Tools. | Allow additional servers |
| 9 | Ctrl+K, Activity | Press `Ctrl+K`, type "write" to jump to a tool, then open **Activity** and filter by *Writes* and by an app tag. | Visibility of executed actions |
| 10 | README "Connecting additional applications" | Explain `servers.json`, `${VAR}` secrets, the annotations that drive approvals, and the reports server as a template. | Future extensibility |

Fallback if live services fail: show the screenshots in `docs/screenshots/` and the reports in `docs/evidence/`.
