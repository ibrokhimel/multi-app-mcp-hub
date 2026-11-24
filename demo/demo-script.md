# Demo script (about 6 minutes)

Before you start: FreeCAD 1.1 is running with the AI Bridge addon (Task 01), `gh auth status` shows you are logged in, and `npm run dev` has started the app.

| # | Show | Do / say | Requirement covered |
|---|---|---|---|
| 1 | Dashboard, Applications sidebar | "4 applications connected over 2 transports. Two of the servers are our own: Reports and FreeCAD." Expand the Tools tab and search "report". | Connect 3+ servers; discover capabilities; visibility of tools |
| 2 | Chat | Click the example "Which applications are connected and what can they do?" | Show connected apps and actions |
| 3 | Chat + Activity | *"List the files in the sandbox samples folder."* Reads run automatically ("auto-allowed"). | Tool selection; real execution; results |
| 4 | Approval card | *"Read the sample files in the sandbox and create a structured report called sprint-14-summary with risks, action items and a ticket breakdown."* When the card appears, explain the reason, the arguments and the three buttons, then click **Allow**. Click **Open** on the result. | User control; multi-app workflow (Filesystem → Reports) |
| 5 | Island | Press `Ctrl+Shift+Space`. In the island: *"In FreeCAD, create a 80x50x10 mm plate with a 6 mm hole in each corner 8 mm from the edges, then create a report called freecad-plate-report with its dimensions and volume."* Approve from the island. Show FreeCAD updating. | FreeCAD + document workflow; island UX |
| 6 | Deny + Stop | *"Delete the sprint-14-summary report."* Click **Deny**. The assistant does not retry. Start another request and press **Stop** (or `Esc`). | Permissions; cancellation |
| 7 | Failure | Close FreeCAD and ask *"What is the current FreeCAD design?"* The tool fails, the activity entry turns red, and the assistant explains what went wrong. | Handle unsuccessful executions |
| 8 | Add application | **+ Add application** → Paste JSON. Re-add a server or add a new one (for example an SQLite server via `uvx mcp-server-sqlite`). It connects and its tools appear. Disable it with the toggle. | Allow additional servers |
| 9 | README "Connecting additional applications" | Explain `servers.json`, `${VAR}` secrets, the annotations that drive approvals, and the reports server as a template. | Future extensibility |

Fallback if live services fail: show the screenshots in `docs/screenshots/` and the reports in `docs/evidence/`.
