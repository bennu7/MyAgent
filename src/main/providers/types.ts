export interface ModelInfo {
  id: string
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  contextWindow?: number
  inputPrice?: number
  outputPrice?: number
}

export interface Message {
  role: 'user' | 'assistant' | 'tool'
  content: string
  toolCalls?: ToolCall[]
  toolResults?: ToolResult[]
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
}

export interface StreamChunk {
  text?: string
  toolCallStart?: { id: string; name: string }
  toolCallArgs?: { id: string; args: string }
  toolCallEnd?: { id: string }
}

export interface GenerateRequest {
  model: string
  system?: string
  messages: Message[]
  tools?: ToolDefinition[]
  onChunk?: (chunk: StreamChunk) => void
}

export interface GenerateResult {
  text: string
  toolCalls?: ToolCall[]
  finishReason: string
  usage?: { inputTokens: number; outputTokens: number }
}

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
