import type { GenerateRequest, Message, ModelInfo, ToolDefinition } from '../providers/types'

export const DEFAULT_CONTEXT_LIMIT = 128000
export const OUTPUT_TOKEN_RESERVE = 8000
export const TOOL_LOOP_TOKEN_RESERVE = 12000
export const MAX_TOOL_RESULT_CHARS = 12000
/** Minimum session context fill (vs model window) before manual `/compact` is allowed */
export const MANUAL_COMPACT_MIN_USAGE_RATIO = 0.1
/** Auto compact starts before the safe call budget is exhausted to avoid cliff-edge runs. */
export const AUTO_COMPACT_TRIGGER_RATIO = 0.65
/** Auto compact aims for a healthy working set, not merely "under max context". */
export const AUTO_COMPACT_TARGET_RATIO = 0.35
/** Manual `/compact` is explicit cleanup, so it can compact more aggressively. */
export const MANUAL_COMPACT_TARGET_RATIO = 0.3

const INDONESIAN_HINTS = [
  'yang',
  'dan',
  'dengan',
  'untuk',
  'dari',
  'pada',
  'adalah',
  'atau',
  'tidak',
  'ini'
]

export class TokenManager {
  estimateTokens(text: string): number {
    if (!text) return 0

    const ratio = this.detectRatio(text)
    return Math.ceil(text.length * ratio * 1.15)
  }

  estimateMessageTokens(messages: Message[]): number {
    return messages.reduce((total, message) => {
      const cleanParts = message.contentParts?.map((part) => {
        if (part.type === 'text') {
          return part
        } else if (part.type === 'image') {
          return {
            type: 'image' as const,
            mimeType: part.mimeType,
            data: '[IMAGE_DATA_PLACEHOLDER]'
          }
        }
        return part
      })

      const serializable: any = {
        role: message.role,
        content: message.content,
        toolCalls: message.toolCalls,
        toolResults: message.toolResults,
        providerReasoning: message.providerReasoning
      }

      if (cleanParts) {
        serializable.contentParts = cleanParts
      }

      let tokens = this.estimateTokens(JSON.stringify(serializable))

      if (message.contentParts) {
        const imageCount = message.contentParts.filter((p) => p.type === 'image').length
        tokens += imageCount * 1000
      }

      return total + tokens
    }, 0)
  }

  estimateToolTokens(tools?: ToolDefinition[]): number {
    if (!tools || tools.length === 0) return 0
    return this.estimateTokens(JSON.stringify(tools))
  }

  getModelContextLimit(modelId: string, availableModels: ModelInfo[] = []): number {
    const matched = availableModels.find((model) => model.id === modelId || model.name === modelId)
    if (matched?.contextWindow) {
      return matched.contextWindow
    }

    const lowerName = modelId.toLowerCase()
    if (
      lowerName.includes('1m') ||
      lowerName.includes('1000k') ||
      lowerName.includes('1,000,000')
    ) {
      return 1000000
    }
    if (lowerName.includes('gemini')) {
      return lowerName.includes('pro') ? 2097152 : 1048576
    }
    if (lowerName.includes('o3-mini') || lowerName.includes('o1')) {
      return 200000
    }
    if (lowerName.includes('gpt') || lowerName.includes('claude') || lowerName.includes('128k')) {
      return DEFAULT_CONTEXT_LIMIT
    }
    if (lowerName.includes('mistral') || lowerName.includes('mixtral')) {
      return 32768
    }
    if (lowerName.includes('deepseek')) {
      return 200000
    }

    return DEFAULT_CONTEXT_LIMIT
  }

  getModelMaxOutputLimit(modelId: string, availableModels: ModelInfo[] = []): number {
    const matched = availableModels.find((model) => model.id === modelId || model.name === modelId)
    if (matched?.maxOutput) {
      return matched.maxOutput
    }

    const lowerName = modelId.toLowerCase()
    if (lowerName.includes('128k') || lowerName.includes('128,000')) {
      return 128000
    }

    return OUTPUT_TOKEN_RESERVE
  }

  getTokenBudget(contextLimit: number): number {
    return Math.max(1000, contextLimit - OUTPUT_TOKEN_RESERVE - TOOL_LOOP_TOKEN_RESERVE)
  }

  getAutoCompactTriggerBudget(contextLimit: number): number {
    return Math.max(1000, Math.floor(contextLimit * AUTO_COMPACT_TRIGGER_RATIO))
  }

  getAutoCompactTargetBudget(contextLimit: number): number {
    return Math.max(1000, Math.floor(contextLimit * AUTO_COMPACT_TARGET_RATIO))
  }

  getManualCompactTargetBudget(contextLimit: number): number {
    return Math.max(1000, Math.floor(contextLimit * MANUAL_COMPACT_TARGET_RATIO))
  }

  estimateRequestTokens(req: Pick<GenerateRequest, 'system' | 'messages' | 'tools'>): number {
    return (
      this.estimateTokens(req.system || '') +
      this.estimateMessageTokens(req.messages) +
      this.estimateToolTokens(req.tools)
    )
  }

  trimToolResult(result: unknown): unknown {
    const serialized = JSON.stringify(result)
    if (!serialized || serialized.length <= MAX_TOOL_RESULT_CHARS) {
      return result
    }

    return {
      truncated: true,
      originalChars: serialized.length,
      preview: serialized.slice(0, MAX_TOOL_RESULT_CHARS)
    }
  }

  private detectRatio(text: string): number {
    if (this.looksLikeCode(text)) return 1 / 3.2
    if (this.hasCjkOrEmoji(text)) return 1.33
    if (this.looksIndonesian(text)) return 1 / 3
    return 1 / 4
  }

  private looksLikeCode(text: string): boolean {
    if (text.includes('```')) return true
    const codeHints = [
      'const ',
      'let ',
      'function ',
      'import ',
      'export ',
      '=>',
      '{',
      '}',
      'SELECT '
    ]
    const hits = codeHints.filter((hint) => text.includes(hint)).length
    return hits >= 2
  }

  private hasCjkOrEmoji(text: string): boolean {
    return /[\u{1F300}-\u{1FAFF}\u3040-\u30ff\u3400-\u9fff]/u.test(text)
  }

  private looksIndonesian(text: string): boolean {
    const lower = text.toLowerCase()
    const words = lower.split(/\W+/).filter(Boolean)
    if (words.length === 0) return false
    const hits = words.filter((word) => INDONESIAN_HINTS.includes(word)).length
    const nonAsciiRatio = [...text].filter((char) => char.charCodeAt(0) > 127).length / text.length
    return hits >= 2 || (nonAsciiRatio > 0 && nonAsciiRatio < 0.1)
  }
}

export const tokenManager = new TokenManager()
