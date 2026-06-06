export interface ToolCall {
  id: string
  step: number
  toolName: string
  toolArgs: Record<string, unknown>
  toolResult?: unknown
  status: 'executing' | 'completed' | 'failed'
}

export interface Message {
  id: string
  role: 'user' | 'assistant' | 'tool'
  content: string
  agentName?: string
  timestamp: Date
  toolName?: string
  toolArgs?: Record<string, unknown>
  toolStatus?: 'executing' | 'completed'
  step?: number
  toolCalls?: ToolCall[]
  inputTokens?: number
  outputTokens?: number
  isSummary?: boolean
  isCompacted?: boolean
  compactBoundary?: {
    archivedCount: number
    compactedAt: Date
  }
  responseDurationMs?: number
}
