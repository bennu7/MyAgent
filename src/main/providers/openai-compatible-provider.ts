import { getApiKey } from '../safe-storage'
import { resolveModelTypeFromCapabilities } from '../agent/model'
import { toolRegistry } from '../tools/tool-registry'
import { firstNonBlank } from './reasoning-utils'
import {
  parseRetryAfterMs,
  sleep,
  RATE_LIMIT_RETRY_CONFIG,
  RateLimitError
} from './rate-limit-utils'
import type {
  GenerateRequest,
  GenerateResult,
  Message,
  ModelInfo,
  ModelProvider,
  ToolCall
} from './types'

export interface OpenAICompatibleProviderConfig {
  id: string
  name: string
  base_url: string
}

export function buildOpenAICompatibleChatUrl(baseUrl: string): string {
  return `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`
}

export function messageToOpenAICompatibleMessages(msg: Message): Record<string, unknown>[] {
  if (msg.role === 'tool') {
    if (msg.toolResults && msg.toolResults.length > 0) {
      return msg.toolResults.map((tr) => ({
        role: 'tool',
        content: typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result),
        tool_call_id: tr.callId
      }))
    }
    return [
      {
        role: 'tool',
        content: msg.content,
        tool_call_id: ''
      }
    ]
  }

  if (msg.toolCalls) {
    return [
      {
        role: 'assistant',
        content: msg.content,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: JSON.stringify(tc.args)
          }
        }))
      }
    ]
  }

  let content: string | Record<string, unknown>[] = msg.content
  if (msg.contentParts && msg.contentParts.length > 0) {
    content = msg.contentParts.map((part) => {
      if (part.type === 'text') {
        return { type: 'text', text: part.text }
      }
      return {
        type: 'image_url',
        image_url: {
          url: `data:${part.mimeType};base64,${part.data}`
        }
      }
    })
  }

  return [
    {
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content
    }
  ]
}

/**
 * Generic provider for user-defined OpenAI-compatible chat completion endpoints.
 *
 * The provider intentionally assumes ChatGPT-style `/chat/completions` requests
 * and manual model registration. Provider-specific quirks remain in dedicated
 * built-in providers such as AgentRouter, OpenRouter, OpenCode, and Gemini.
 */
export class OpenAICompatibleProvider implements ModelProvider {
  id: string
  name: string
  private baseUrl: string

  constructor(config: OpenAICompatibleProviderConfig) {
    this.id = config.id
    this.name = config.name
    this.baseUrl = config.base_url.trim().replace(/\/+$/, '')
  }

  isConfigured(): boolean {
    return !!getApiKey(`${this.id}-api-key`)
  }

  async listModels(): Promise<ModelInfo[]> {
    const { customModelService } = await import('../services/custom-model-service')
    const customModels = customModelService
      .listCustomModels()
      .filter((model) => model.host === this.id)

    return customModels.map((model) => ({
      id: model.model_id,
      name: model.model_id,
      displayName: model.display_name,
      description: `Manual ${this.name} Model`,
      supportedMethods: ['generateContent'],
      type: resolveModelTypeFromCapabilities(model.capabilities),
      contextWindow: model.context_window || 128000,
      maxOutput: model.max_output || undefined
    }))
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const apiKey = getApiKey(`${this.id}-api-key`)
    if (!apiKey) throw new Error(`${this.name} API key not configured`)

    const messages: Record<string, unknown>[] = []
    if (req.system) {
      messages.push({ role: 'system', content: req.system })
    }
    messages.push(...req.messages.flatMap((msg) => messageToOpenAICompatibleMessages(msg)))

    const requestBody: Record<string, unknown> = {
      model: req.model,
      messages,
      tools: req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined,
      max_tokens: 4096
    }
    if (req.onChunk) {
      requestBody.stream = true
      // Omit stream_options for custom providers to prevent errors on local servers (Ollama, LM Studio)
    }

    let response: Response | null = null
    const maxRetries = RATE_LIMIT_RETRY_CONFIG.maxRetries
    let delayMs = RATE_LIMIT_RETRY_CONFIG.baseDelayMs

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      response = await fetch(buildOpenAICompatibleChatUrl(this.baseUrl), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(requestBody),
        signal: req.signal
      })

      if (response.ok) break

      if (response.status === 429 && attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(response.headers) || delayMs
        await sleep(retryAfterMs)
        delayMs *= RATE_LIMIT_RETRY_CONFIG.backoffMultiplier
        continue
      }

      break
    }

    if (!response || !response.ok) {
      const res = response
      const status = res?.status || 0
      const error = res ? await res.text().catch(() => '') : ''
      if (status === 429) {
        const retryAfterMs = parseRetryAfterMs(res?.headers) || 30000
        throw new RateLimitError(`${this.name} API error: 429 - Rate limit reached. ${error}`, {
          retryAfterMs,
          provider: this.id,
          model: req.model
        })
      }
      throw new Error(`${this.name} API error: ${status} - ${error}`)
    }

    const res = response
    if (req.onChunk) {
      return this.readStreamingResponse({ response: res, onChunk: req.onChunk })
    }

    const data = (await res.json()) as {
      choices: Array<{
        message: {
          content: string | null
          reasoning?: string | null
          reasoning_content?: string | null
          tool_calls?: Array<{
            id: string
            type: string
            function: { name: string; arguments: string }
          }>
        }
        finish_reason?: string | null
      }>
      usage?: {
        prompt_tokens: number
        completion_tokens: number
        prompt_tokens_details?: { cached_tokens?: number }
      }
    }

    const choice = data.choices[0]
    const toolCalls = parseToolCalls(choice.message.tool_calls)
    const rawReasoning = firstNonBlank(choice.message.reasoning_content, choice.message.reasoning)

    return {
      text: choice.message.content || '',
      reasoning: rawReasoning?.trim() ? rawReasoning : undefined,
      reasoningKind: 'provider_reasoning',
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: choice.finish_reason || 'stop',
      usage: {
        inputTokens: data.usage?.prompt_tokens || 0,
        outputTokens: data.usage?.completion_tokens || 0,
        cachedReadTokens: data.usage?.prompt_tokens_details?.cached_tokens || undefined
      }
    }
  }

  private async readStreamingResponse({
    response,
    onChunk
  }: {
    response: Response
    onChunk: NonNullable<GenerateRequest['onChunk']>
  }): Promise<GenerateResult> {
    if (!response.body) {
      throw new Error(`${this.name} API error: Response body is null`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let text = ''
    let reasoning = ''
    let finishReason = 'stop'
    let usage = {
      inputTokens: 0,
      outputTokens: 0,
      cachedReadTokens: undefined as number | undefined
    }
    const toolCallsMap = new Map<number, { id: string; name: string; arguments: string }>()

    while (true) {
      const { value, done } = await reader.read()
      if (value) {
        buffer += decoder.decode(value, { stream: !done })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (let line of lines) {
          line = line.trim()
          if (!line || !line.startsWith('data:')) continue
          const dataStr = line.substring(5).trim()
          if (dataStr === '[DONE]') break

          try {
            const parsed = JSON.parse(dataStr)
            if (parsed.usage) {
              usage = {
                inputTokens: parsed.usage.prompt_tokens || usage.inputTokens,
                outputTokens: parsed.usage.completion_tokens || usage.outputTokens,
                cachedReadTokens:
                  parsed.usage.prompt_tokens_details?.cached_tokens || usage.cachedReadTokens
              }
            }

            const choice = parsed.choices?.[0]
            if (!choice) continue
            if (choice.finish_reason) finishReason = choice.finish_reason

            const delta = choice.delta || {}
            const reasoningDelta = delta.reasoning_content || delta.reasoning || ''
            const textDelta = delta.content || ''

            if (reasoningDelta) reasoning += reasoningDelta
            if (textDelta) text += textDelta
            if (textDelta || reasoningDelta) {
              onChunk({
                text: textDelta || undefined,
                reasoning: reasoningDelta || undefined
              })
            }

            if (Array.isArray(delta.tool_calls)) {
              delta.tool_calls.forEach((tc, arrIdx) => {
                const index = tc.index !== undefined ? tc.index : arrIdx
                if (!toolCallsMap.has(index)) {
                  toolCallsMap.set(index, {
                    id: tc.id || '',
                    name: tc.function?.name || '',
                    arguments: ''
                  })
                }
                const accumulated = toolCallsMap.get(index)!
                if (tc.id) accumulated.id = tc.id
                if (tc.function?.name) accumulated.name = tc.function.name
                if (tc.function?.arguments) accumulated.arguments += tc.function.arguments
              })
            }
          } catch {
            // SSE chunks can split JSON tokens across lines; keep reading.
          }
        }
      }
      if (done) break
    }

    const toolCalls = Array.from(toolCallsMap.values())
      .filter((tc) => tc.name)
      .map((tc) => parseToolCall(tc))

    return {
      text,
      reasoning: reasoning.trim() ? reasoning : undefined,
      reasoningKind: 'provider_reasoning',
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason,
      usage
    }
  }
}

function parseToolCalls(
  rawToolCalls?: Array<{ id: string; type: string; function: { name: string; arguments: string } }>
): ToolCall[] {
  if (!rawToolCalls) return []
  return rawToolCalls
    .filter((tc) => tc.type === 'function')
    .map((tc) =>
      parseToolCall({ id: tc.id, name: tc.function.name, arguments: tc.function.arguments })
    )
}

function parseToolCall(tc: { id: string; name: string; arguments: string }): ToolCall {
  try {
    return { id: tc.id, name: tc.name, args: JSON.parse(tc.arguments || '{}') }
  } catch {
    return { id: tc.id, name: tc.name, args: {} }
  }
}
