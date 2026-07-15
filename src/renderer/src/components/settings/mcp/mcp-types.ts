import type { McpLogLevel, McpServerEntry } from '@renderer/stores/mcp-store'

export type LogLevelFilter = 'all' | McpLogLevel

export type McpModalMode = 'add' | 'edit' | null

export interface McpServerModalSubmitParams {
  id?: string
  name: string
  description?: string
  transport: 'http' | 'stdio' | 'sse'
  url?: string
  command?: string
  args?: string[]
  headers?: Record<string, string>
  env?: Record<string, string>
  timeoutMs?: number
}

export interface McpServerModalProps {
  mode: 'add' | 'edit'
  server: McpServerEntry | null
  onClose: () => void
  onSubmit: (params: McpServerModalSubmitParams) => Promise<{ success: boolean; error?: string }>
}
