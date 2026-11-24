#!/usr/bin/env node
/** Reports MCP server (stdio). Logs to stderr only; stdout is the protocol channel. */
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createReportsServer } from './server.js';

const outputDir = path.resolve(process.env.REPORTS_OUTPUT_DIR || path.join(process.cwd(), 'reports-output'));
await mkdir(outputDir, { recursive: true });
const server = createReportsServer({ outputDir });
await server.connect(new StdioServerTransport());
console.error(`[reports] ready, output dir: ${outputDir}`);
