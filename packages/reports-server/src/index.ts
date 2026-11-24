#!/usr/bin/env node
/**
 * Reports MCP server (stdio). Phase 1 placeholder: starts and exposes a `ping` tool.
 * Report tools are added in phase 3.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const server = new McpServer({ name: 'reports', version: '0.1.0' });

server.registerTool(
  'ping',
  {
    title: 'Ping',
    description: 'Health check. Returns "pong".',
    annotations: { readOnlyHint: true },
  },
  async () => ({ content: [{ type: 'text', text: 'pong' }] }),
);

await server.connect(new StdioServerTransport());
