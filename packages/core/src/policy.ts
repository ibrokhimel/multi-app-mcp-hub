import type { ApprovalPolicy, ToolInfo } from './types.js';

export type ApprovalDecision = 'auto' | 'ask';

/** Tool-name prefixes that indicate a read-only tool when the server gives no annotation. */
const READ_PREFIXES = ['get', 'list', 'read', 'search', 'find', 'fetch', 'describe', 'show', 'view', 'query', 'ping', 'directory', 'inspect'];

export function guessReadOnly(toolName: string): boolean {
  const first = toolName.toLowerCase().split(/[_\-.]/)[0] ?? '';
  return READ_PREFIXES.includes(first);
}

/** Converts MCP tool annotations into our read-only / destructive flags. */
export function classifyTool(name: string, annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }) {
  if (annotations && typeof annotations.readOnlyHint === 'boolean') {
    return {
      readOnly: annotations.readOnlyHint,
      readOnlySource: 'annotation' as const,
      destructive: !annotations.readOnlyHint && annotations.destructiveHint !== false,
    };
  }
  const readOnly = guessReadOnly(name);
  return { readOnly, readOnlySource: 'heuristic' as const, destructive: !readOnly };
}

/**
 * Decides whether a tool call may run automatically.
 * Unknown tools are always asked about: being cautious is the safe default.
 */
export function decideApproval(
  policy: ApprovalPolicy,
  tool: ToolInfo | undefined,
  sessionAllowed: boolean,
): { decision: ApprovalDecision; reason: string } {
  if (sessionAllowed) return { decision: 'auto', reason: 'Allowed for this session' };
  if (policy === 'never') return { decision: 'auto', reason: 'Server is trusted (no approval needed)' };
  if (policy === 'always') return { decision: 'ask', reason: 'This server requires approval for every action' };
  if (!tool) return { decision: 'ask', reason: 'Unknown tool — approval required' };
  if (tool.readOnly) return { decision: 'auto', reason: 'Read-only tool' };
  return {
    decision: 'ask',
    reason: tool.destructive ? 'This action can modify or delete data' : 'This action changes data',
  };
}

/** Claude Agent SDK exposes MCP tools as `mcp__<server>__<tool>`. */
export function parseMcpToolName(fullName: string): { server: string; tool: string } | undefined {
  // server ids never contain "__" (enforced in types.ts), so the first "__" after the prefix splits them
  const m = /^mcp__(.+?)__(.+)$/.exec(fullName);
  if (!m) return undefined;
  return { server: m[1]!, tool: m[2]! };
}
