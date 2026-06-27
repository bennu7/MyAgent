export interface ModelInfo {
  id: string
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  contextWindow?: number
  maxOutput?: number
  inputPrice?: number
  outputPrice?: number
}

export type ContentPart =
  | {
      type: 'text'
      text: string
    }
  | {
      type: 'image'
      mimeType: string
      data: string // base64
    }

export interface Message {
  role: 'user' | 'assistant' | 'tool'
  content: string
  contentParts?: ContentPart[]
  toolCalls?: ToolCall[]
  toolResults?: ToolResult[]
  providerReasoning?: ProviderReasoningContinuation
}

export interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface ToolResult {
  callId: string
  name: string
  result: Record<string, unknown>
  /** SHA-1 of (toolName + normalizedArgsKey + rawResultJson). Used by pruneOlderToolResults to drop duplicate reads. */
  contentHash?: string
}

export interface GenerateRequest {
  model: string
  system?: string
  messages: Message[]
  tools?: ToolDefinition[]
  signal?: AbortSignal
  onChunk?: (chunk: { text?: string; reasoning?: string }) => void
}

export interface GenerateResult {
  text: string
  reasoning?: string
  reasoningKind?: ReasoningKind
  providerReasoning?: ProviderReasoningContinuation
  toolCalls?: ToolCall[]
  finishReason: string
  usage?: {
    inputTokens: number
    outputTokens: number
    cachedReadTokens?: number
    cacheCreationTokens?: number
  }
}

export type ReasoningKind = 'provider_summary' | 'provider_reasoning' | 'assistant_narration'

/**
 * Opaque provider data required to continue interleaved reasoning across tool calls.
 *
 * This metadata is kept only inside the active agent run. It is not persisted or
 * rehydrated into later user turns because provider contracts differ substantially.
 */
export type ProviderReasoningContinuation =
  | { type: 'reasoning_content'; content: string }
  | { type: 'reasoning_details'; details: unknown[] }

export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface ModelProvider {
  id: string
  name: string
  isConfigured(): boolean
  listModels(): Promise<ModelInfo[]>
  generate(req: GenerateRequest): Promise<GenerateResult>
}
