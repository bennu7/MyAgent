/**
 * Shared MCP Hub types for config, transport, and runtime status.
 */

export type McpTransportKind = 'http' | 'stdio' | 'sse' | 'internal'

export interface McpServerRow {
  id: string
  name: string
  description: string | null
  enabled: number
  transport: McpTransportKind
  url: string | null
  command: string | null
  args: string | null
  cwd: string | null
  headers: string | null
  env: string | null
  allowed_tools: string | null
  disabled_tools: string | null
  timeout_ms: number
  sort_order: number
  is_builtin: number
  created_at: string
  updated_at: string
}

export interface McpServerConfig {
  id: string
  name: string
  description?: string
  enabled: boolean
  transport: McpTransportKind
  url?: string
  command?: string
  args?: string[]
  cwd?: string
  headers?: Record<string, string>
  env?: Record<string, string>
  allowedTools?: string[]
  disabledTools?: string[]
  timeoutMs: number
  sortOrder: number
  isBuiltin: boolean
  createdAt: string
  updatedAt: string
}

export interface McpToolInfo {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

export type McpRuntimeState = 'idle' | 'connecting' | 'connected' | 'error'

export interface McpServerStatus {
  serverId: string
  state: McpRuntimeState
  connected: boolean
  lastError: string | null
  toolCount: number | null
  lastCheckedAt: string | null
}

export interface McpConnectResult {
  success: boolean
  toolCount?: number
  error?: string
}

export interface McpTestResult {
  success: boolean
  status: McpServerStatus
  tools?: McpToolInfo[]
  error?: string
}

/**
 * Transport contract for MCP servers.
 *
 * - HttpStreamableTransport: remote Streamable HTTP (Context7)
 * - StdioTransport: child process JSON-RPC
 * - InternalExaTransport: in-process Exa API adapter (no remote MCP wire)
 */
export interface McpTransport {
  connect(): Promise<void>
  close(): Promise<void>
  listTools(): Promise<McpToolInfo[]>
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>
}
