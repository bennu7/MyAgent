export interface ToolCall {
  id: string
  step: number
  toolName: string
  toolArgs: Record<string, unknown>
  toolResult?: unknown
  status: 'executing' | 'completed' | 'skipped' | 'failed'
  durationMs?: number
  resultSizeBytes?: number
}

export interface ReasoningPart {
  id: string
  step: number
  kind: 'provider_summary' | 'provider_reasoning' | 'assistant_narration'
  content: string
  truncated?: boolean
}

export interface ImageAttachment {
  id: string
  file?: File
  name: string
  mimeType: string
  size: number
  dataUrl: string
}

export type ContentPart =
  | {
      type: 'text'
      text: string
    }
  | {
      type: 'image'
      mimeType: string
      data: string // base64 encoded
      fileName?: string
    }

export interface SubtaskInfo {
  id: string
  title: string
  description: string
  workerType: 'coder' | 'research'
  status: 'pending' | 'executing' | 'completed' | 'failed'
  result?: string
  streamChunks?: string
}

export interface Message {
  id: string
  tempId?: string
  role: 'user' | 'assistant' | 'tool'
  content: string
  /** Legacy flattened reasoning text retained for older persisted rows. */
  reasoning?: string
  reasoningParts?: ReasoningPart[]
  agentName?: string
  timestamp: Date
  toolName?: string
  toolArgs?: Record<string, unknown>
  toolStatus?: 'executing' | 'completed'
  step?: number
  toolCalls?: ToolCall[]
  inputTokens?: number
  outputTokens?: number
  cachedReadTokens?: number
  cacheCreationTokens?: number
  isSummary?: boolean
  isCompacted?: boolean
  compactBoundary?: {
    archivedCount: number
    compactedAt: Date
  }
  responseDurationMs?: number
  contentParts?: ContentPart[]
  attachments?: ImageAttachment[]
  subtasks?: SubtaskInfo[]
}
