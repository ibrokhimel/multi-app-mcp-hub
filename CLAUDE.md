# Task 3 — Multi-Application MCP Integration

@../_brief/COMMON.md

## Objective
Build a functional environment that lets an AI assistant interact with multiple existing applications through MCP.

## Expected functionality
- Connect **at least three different MCP servers**.
- Discover the available capabilities of connected applications.
- Select appropriate tools based on user instructions.
- Execute real actions within connected applications.
- Retrieve and present execution results.
- Perform at least one task involving multiple connected applications.
- Handle unsuccessful tool executions.
- Allow additional MCP servers to be connected.
- Provide visibility into available tools and executed actions.
- Maintain appropriate user control and permissions.
- **At least one MCP server must be independently developed or substantially extended during the assignment.**
- FreeCAD may be one of the three integrations; the others are free choice.

## Example requests
- "Find information in one application and save the results in another."
- "Retrieve the current design information from FreeCAD and create a document containing the results."
- "Read this file, extract the relevant information and create a structured report."
- "Show me which applications are connected and what actions are available."

## UI/UX expectations
- Intuitive interface for connecting, managing and interacting with the available applications.
- Users understand which tools are connected, what actions are being performed and whether they succeeded.

## Required demonstration
- At least three working MCP servers.
- Real tool execution.
- At least one workflow spanning multiple applications.
- Explain how additional applications could be connected in the future.

## Cross-task notes
- The FreeCAD MCP server from `../01-freecad-mcp` can count as the independently developed/extended server.
