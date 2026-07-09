import OpenAI from 'openai'
import { getApiKey } from '../safe-storage'
import type {
  ModelProvider,
  ModelInfo,
  GenerateRequest,
  GenerateResult,
  Message,
  ToolCall
} from './types'
import { toolRegistry } from '../tools/tool-registry'
import { resolveModelTypeFromCapabilities } from '../agent/model'
import { firstNonBlank } from './reasoning-utils'
import {
  isRateLimitError,
  sleep,
  RATE_LIMIT_RETRY_CONFIG,
  RateLimitError
} from './rate-limit-utils'

const CURATED_MODELS = ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'o1-mini']

export function messageToOpenAIMessages(msg: Message): OpenAI.ChatCompletionMessageParam[] {
  if (msg.role === 'tool') {
    if (msg.toolResults && msg.toolResults.length > 0) {
      return msg.toolResults.map((tr) => ({
        role: 'tool' as const,
        content: typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result),
        tool_call_id: tr.callId
      }))
    }
    return [
      {
        role: 'tool' as const,
        content: msg.content,
        tool_call_id: ''
      }
    ]
  }

  if (msg.toolCalls) {
    return [
      {
        role: 'assistant' as const,
        content: msg.content,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args)
          }
        }))
      }
    ]
  }

  let content: string | any[] = msg.content

  if (msg.contentParts && msg.contentParts.length > 0) {
    content = msg.contentParts.map((part) => {
      if (part.type === 'text') {
        return { type: 'text' as const, text: part.text }
      } else if (part.type === 'image') {
        return {
          type: 'image_url' as const,
          image_url: {
            url: `data:${part.mimeType};base64,${part.data}`
          }
        }
      }
      return { type: 'text' as const, text: '' }
    })
  }

  return [
    {
      role: msg.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content
    }
  ]
}

export class OpenAIProvider implements ModelProvider {
  id = 'openai'
  name = 'OpenAI'
  private client: OpenAI | null = null

  isConfigured(): boolean {
    const key = getApiKey('openai-api-key')
    return !!key
  }

  private getClient(): OpenAI {
    if (!this.client) {
      const apiKey = getApiKey('openai-api-key')
      if (!apiKey) throw new Error('OpenAI API key not configured')
      this.client = new OpenAI({ apiKey })
    }
    return this.client
  }

  async listModels(): Promise<ModelInfo[]> {
    const limits: Record<string, number> = {
      'gpt-4o': 128000,
      'gpt-4o-mini': 128000,
      'o3-mini': 200000,
      'o1-mini': 128000,
      o1: 200000
    }
    const curated = CURATED_MODELS.map((id) => ({
      id,
      name: id,
      displayName: id,
      description: `Context: ${(limits[id] || 128000).toLocaleString()} tokens`,
      supportedMethods: ['generateContent'],
      type: id.includes('gpt-4o') || id === 'o1' ? ('vision' as const) : ('text' as const),
      contextWindow: limits[id] || 128000
    }))

    try {
      const { customModelService } = await import('../services/custom-model-service')
      const customModels = customModelService.listCustomModels().filter((m) => m.host === 'openai')
      const manual = customModels.map((m) => ({
        id: m.model_id,
        name: m.model_id,
        displayName: m.display_name,
        description: 'Manual OpenAI Model',
        supportedMethods: ['generateContent'],
        type: resolveModelTypeFromCapabilities(m.capabilities),
        contextWindow: m.context_window || 128000,
        maxOutput: m.max_output || undefined
      }))
      const manualIds = new Set(manual.map((m) => m.id))
      const uniqueCurated = curated.filter((m) => !manualIds.has(m.id))
      return [...manual, ...uniqueCurated]
    } catch (error) {
      console.error('Error loading custom OpenAI models:', error)
      return curated
    }
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const client = this.getClient()
    const messages: OpenAI.ChatCompletionMessageParam[] = []

    if (req.system) {
      messages.push({ role: 'system', content: req.system })
    }

    messages.push(...req.messages.flatMap((msg) => messageToOpenAIMessages(msg)))

    let totalImages = 0
    messages.forEach((msg) => {
      if (Array.isArray(msg.content)) {
        msg.content.forEach((part) => {
          if (part.type === 'image_url') {
            totalImages++
          }
        })
      }
    })
    if (totalImages > 0) {
      console.log(
        `[MULTIMODAL_FLOW] [OpenAIProvider] Sending API request with ${totalImages} image(s) to model "${req.model}"`
      )
    }

    const tools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined

    let response: any = null
    const maxRetries = RATE_LIMIT_RETRY_CONFIG.maxRetries
    let delayMs = RATE_LIMIT_RETRY_CONFIG.baseDelayMs

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        response = await client.chat.completions.create(
          {
            model: req.model,
            messages,
            tools
          },
          { signal: req.signal }
        )
        break
      } catch (err: any) {
        if (isRateLimitError(err)) {
          if (attempt < maxRetries) {
            await sleep(delayMs)
            delayMs *= RATE_LIMIT_RETRY_CONFIG.backoffMultiplier
            continue
          }
          throw new RateLimitError(
            `OpenAI API error: 429 - Rate limit reached. ${err.message || String(err)}`,
            {
              retryAfterMs: 30000,
              provider: this.id,
              model: req.model
            }
          )
        }
        throw err
      }
    }

    const choice = response.choices[0]
    let text = ''
    const toolCalls: ToolCall[] = []

    if (choice.message.content) {
      text = choice.message.content
    }

    // Chat Completions does not expose OpenAI raw reasoning. Keep compatibility
    // with non-standard proxies without claiming this is an official o-series field.
    const extendedMessage = choice.message as {
      reasoning_content?: string
      reasoning?: string
    }
    const reasoning = firstNonBlank(extendedMessage.reasoning_content, extendedMessage.reasoning)

    if (choice.message.tool_calls) {
      for (const tc of choice.message.tool_calls) {
        if (tc.type === 'function') {
          toolCalls.push({
            id: tc.id,
            name: tc.function.name,
            args: JSON.parse(tc.function.arguments || '{}')
          })
        }
      }
    }

    return {
      text,
      reasoning: reasoning?.trim() ? reasoning : undefined,
      reasoningKind: 'provider_reasoning',
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: choice.finish_reason || 'unknown',
      usage: {
        inputTokens: response.usage?.prompt_tokens || 0,
        outputTokens: response.usage?.completion_tokens || 0,
        cachedReadTokens: (response.usage as any)?.prompt_tokens_details?.cached_tokens || undefined
      }
    }
  }
}
