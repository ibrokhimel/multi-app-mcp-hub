import { z } from 'zod';

/** How much user confirmation a server's tools need. */
export const ApprovalPolicySchema = z.enum([
  'always', // ask before every tool call
  'writes', // ask only for tools that are not read-only
  'never', // never ask (trusted server)
]);
export type ApprovalPolicy = z.infer<typeof ApprovalPolicySchema>;

const IdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, 'id must be lowercase letters, digits, "-" or "_" (max 40 chars)')
  .refine((id) => !id.includes('__'), 'id must not contain "__" (reserved as tool-name separator)');

const BaseServerSchema = z.object({
  id: IdSchema,
  name: z.string().min(1).max(80),
  description: z.string().max(300).optional(),
  enabled: z.boolean().default(true),
  approval: ApprovalPolicySchema.default('writes'),
});

export const StdioServerSchema = BaseServerSchema.extend({
  transport: z.literal('stdio'),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).optional(),
});

export const HttpServerSchema = BaseServerSchema.extend({
  transport: z.literal('http'),
  url: z.string().min(1),
  headers: z.record(z.string(), z.string()).optional(),
});

export const ServerConfigSchema = z.discriminatedUnion('transport', [StdioServerSchema, HttpServerSchema]);
export type ServerConfig = z.infer<typeof ServerConfigSchema>;
/** Input form of a server config (defaults not yet applied). */
export type ServerConfigInput = z.input<typeof ServerConfigSchema>;

export const RegistryFileSchema = z.object({
  $comment: z.string().optional(),
  servers: z.array(ServerConfigSchema),
});
export type RegistryFile = z.infer<typeof RegistryFileSchema>;

export interface ToolInfo {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  /** true when the tool only reads data */
  readOnly: boolean;
  /** where `readOnly` came from: MCP annotation or name heuristic */
  readOnlySource: 'annotation' | 'heuristic';
  destructive: boolean;
}

export type ServerConnectionStatus = 'disabled' | 'connecting' | 'connected' | 'error';

export interface ServerStatus {
  id: string;
  name: string;
  description?: string;
  transport: 'stdio' | 'http';
  enabled: boolean;
  approval: ApprovalPolicy;
  status: ServerConnectionStatus;
  error?: string;
  /** server-reported name/version after initialize */
  serverInfo?: { name: string; version: string };
  tools: ToolInfo[];
  connectedAt?: number;
}

export type ActionStatus =
  | 'pending_approval'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'denied'
  | 'cancelled';

export interface ActionRecord {
  id: string;
  runId?: string;
  source: 'agent' | 'manual';
  server: string;
  tool: string;
  args: unknown;
  status: ActionStatus;
  /** how the call was permitted */
  approval?: 'auto' | 'user' | 'denied' | 'yolo';
  /** the user changed the arguments before allowing the call (`args` holds the edited input) */
  edited?: boolean;
  /** arguments as Claude first proposed them, when the user edited them */
  originalArgs?: unknown;
  /** the reason the user gave when denying */
  denyReason?: string;
  startedAt: number;
  finishedAt?: number;
  /** truncated text preview of the result */
  resultPreview?: string;
  error?: string;
}
