import { getApiKey } from '../safe-storage'
import type {
  ModelProvider,
  ModelInfo,
  GenerateRequest,
  GenerateResult,
  Message,
  ToolCall
} from './types'
import { resolveModelTypeFromCapabilities } from '../agent/model'
import { toolRegistry } from '../tools/tool-registry'
import { firstNonBlank } from './reasoning-utils'
import {
  parseRetryAfterMs,
  sleep,
  RATE_LIMIT_RETRY_CONFIG,
  RateLimitError
} from './rate-limit-utils'

export function messageToOpenRouterMessages(msg: Message): Record<string, unknown>[] {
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
    const reasoningDetails =
      msg.providerReasoning?.type === 'reasoning_details'
        ? msg.providerReasoning.details
        : undefined
    return [
      {
        role: 'assistant',
        content: msg.content,
        ...(reasoningDetails ? { reasoning_details: reasoningDetails } : {}),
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

  let content: string | any[] = msg.content

  if (msg.contentParts && msg.contentParts.length > 0) {
    content = msg.contentParts.map((part) => {
      if (part.type === 'text') {
        return { type: 'text', text: part.text }
      } else if (part.type === 'image') {
        return {
          type: 'image_url',
          image_url: {
            url: `data:${part.mimeType};base64,${part.data}`
          }
        }
      }
      return { type: 'text', text: '' }
    })
  }

  return [
    {
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content
    }
  ]
}

export class OpenRouterProvider implements ModelProvider {
  id = 'openrouter'
  name = 'OpenRouter'

  isConfigured(): boolean {
    const key = getApiKey('openrouter-api-key')
    return !!key
  }

  async listModels(): Promise<ModelInfo[]> {
    let manualModels: ModelInfo[] = []
    try {
      const { customModelService } = await import('../services/custom-model-service')
      const customModels = customModelService
        .listCustomModels()
        .filter((m) => m.host === 'openrouter')
      manualModels = customModels.map((m) => ({
        id: m.model_id,
        name: m.model_id,
        displayName: m.display_name,
        description: 'Manual OpenRouter Model',
        supportedMethods: ['generateContent'],
        type: resolveModelTypeFromCapabilities(m.capabilities),
        contextWindow: m.context_window || 128000,
        maxOutput: m.max_output || undefined
      }))
    } catch (error) {
      console.error('Error loading custom OpenRouter models:', error)
    }

    const apiKey = getApiKey('openrouter-api-key')
    if (!apiKey) return manualModels

    try {
      const response = await fetch('https://openrouter.ai/api/v1/models', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        }
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        throw new Error(
          `Failed to fetch OpenRouter models: ${response.status} ${response.statusText} - ${errorText}`
        )
      }

      const data = (await response.json()) as {
        data: Array<{
          id: string
          name: string
          context_length: number
          pricing?: {
            prompt: string
            completion: string
          }
          architecture?: {
            output_modalities: string[]
          }
        }>
      }

      const fetchedModels = data.data.map((model) => ({
        id: model.id,
        name: model.id,
        displayName: model.name,
        description: `Context: ${model.context_length.toLocaleString()} tokens`,
        supportedMethods: ['generateContent'],
        type: model.architecture?.output_modalities?.includes('image')
          ? ('vision' as const)
          : ('text' as const),
        contextWindow: model.context_length,
        inputPrice: model.pricing?.prompt ? parseFloat(model.pricing.prompt) : undefined,
        outputPrice: model.pricing?.completion ? parseFloat(model.pricing.completion) : undefined
      }))

      const manualIds = new Set(manualModels.map((m) => m.id))
      const uniqueFetched = fetchedModels.filter((m) => !manualIds.has(m.id))

      return [...manualModels, ...uniqueFetched]
    } catch (error) {
      console.error('Error fetching OpenRouter models:', error)
      return manualModels
    }
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const apiKey = getApiKey('openrouter-api-key')
    if (!apiKey) throw new Error('OpenRouter API key not configured')

    const messages: Record<string, unknown>[] = []

    if (req.system) {
      messages.push({ role: 'system', content: req.system })
    }

    messages.push(...req.messages.flatMap((msg) => messageToOpenRouterMessages(msg)))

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
        `[MULTIMODAL_FLOW] [OpenRouterProvider] Sending API request with ${totalImages} image(s) to model "${req.model}"`
      )
    }

    const tools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined

    const requestBody: Record<string, any> = {
      model: req.model,
      messages,
      tools,
      max_tokens: 4096
    }
    if (req.onChunk) {
      requestBody.stream = true
      requestBody.stream_options = { include_usage: true }
    }

    let response: Response | null = null
    const maxRetries = RATE_LIMIT_RETRY_CONFIG.maxRetries
    let delayMs = RATE_LIMIT_RETRY_CONFIG.baseDelayMs

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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
        throw new RateLimitError(`OpenRouter API error: 429 - Rate limit reached. ${error}`, {
          retryAfterMs,
          provider: this.id,
          model: req.model
        })
      }
      throw new Error(`OpenRouter API error: ${status} - ${error}`)
    }

    if (req.onChunk) {
      if (!response.body) {
        throw new Error('OpenRouter API error: Response body is null')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let done = false
      let buffer = ''

      let text = ''
      let reasoning = ''
      const reasoningDetails: unknown[] = []
      const toolCallsMap = new Map<number, { id: string; name: string; arguments: string }>()
      let usage = {
        inputTokens: 0,
        outputTokens: 0,
        cachedReadTokens: undefined as number | undefined,
        cacheCreationTokens: undefined as number | undefined
      }
      let finishReason = 'stop'

      while (!done) {
        const { value, done: doneReading } = await reader.read()
        done = doneReading
        if (value) {
          buffer += decoder.decode(value, { stream: !done })
          const lines = buffer.split('\n')
          buffer = lines.pop() || ''

          for (let line of lines) {
            line = line.trim()
            if (!line) continue
            if (line.startsWith('data: ')) {
              const dataStr = line.slice(6).trim()
              if (dataStr === '[DONE]') {
                done = true
                break
              }

              try {
                const parsed = JSON.parse(dataStr)
                if (parsed.usage) {
                  usage = {
                    inputTokens: parsed.usage.prompt_tokens || usage.inputTokens,
                    outputTokens: parsed.usage.completion_tokens || usage.outputTokens,
                    cachedReadTokens:
                      parsed.usage.prompt_tokens_details?.cached_tokens ||
                      parsed.usage.cache_read_input_tokens ||
                      usage.cachedReadTokens,
                    cacheCreationTokens:
                      parsed.usage.cache_creation_input_tokens || usage.cacheCreationTokens
                  }
                }

                const choice = parsed.choices?.[0]
                if (!choice) continue

                if (choice.finish_reason) {
                  finishReason = choice.finish_reason
                }

                const delta = choice.delta || {}

                let textDelta = ''
                let reasoningDelta = ''

                if (delta.reasoning_content) {
                  reasoningDelta = delta.reasoning_content
                  reasoning += reasoningDelta
                } else if (delta.reasoning) {
                  reasoningDelta = delta.reasoning
                  reasoning += reasoningDelta
                }

                if (Array.isArray(delta.reasoning_details)) {
                  reasoningDetails.push(...delta.reasoning_details)
                }

                if (delta.content) {
                  textDelta = delta.content
                  text += textDelta
                }

                if (textDelta || reasoningDelta) {
                  req.onChunk({
                    text: textDelta || undefined,
                    reasoning: reasoningDelta || undefined
                  })
                }

                if (Array.isArray(delta.tool_calls)) {
                  delta.tool_calls.forEach((tc, arrIdx) => {
                    const idx = tc.index !== undefined ? tc.index : arrIdx
                    if (!toolCallsMap.has(idx)) {
                      toolCallsMap.set(idx, {
                        id: tc.id || '',
                        name: tc.function?.name || '',
                        arguments: ''
                      })
                    }
                    const accumulated = toolCallsMap.get(idx)!
                    if (tc.id) {
                      accumulated.id = tc.id
                    }
                    if (tc.function?.name) {
                      accumulated.name = tc.function.name
                    }
                    if (tc.function?.arguments) {
                      accumulated.arguments += tc.function.arguments
                    }
                  })
                }
              } catch (e) {
                // Ignore incomplete lines
              }
            }
          }
        }
      }

      const toolCalls: ToolCall[] = []
      for (const [_, tc] of toolCallsMap.entries()) {
        if (tc.name) {
          try {
            toolCalls.push({
              id: tc.id,
              name: tc.name,
              args: JSON.parse(tc.arguments || '{}')
            })
          } catch (err) {
            console.error('Failed to parse streaming tool call arguments:', tc.arguments, err)
            toolCalls.push({
              id: tc.id,
              name: tc.name,
              args: {}
            })
          }
        }
      }

      const providerReasoning =
        reasoningDetails.length > 0
          ? { type: 'reasoning_details' as const, details: reasoningDetails }
          : undefined

      return {
        text,
        reasoning: reasoning.trim() ? reasoning : undefined,
        reasoningKind: 'provider_reasoning',
        providerReasoning,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: finishReason,
        usage
      }
    }

    const data = (await response.json()) as {
      choices: Array<{
        message: {
          content: string | null
          reasoning?: string | null
          reasoning_content?: string | null
          reasoning_details?: unknown[]
          tool_calls?: Array<{
            id: string
            type: string
            function: { name: string; arguments: string }
          }>
        }
      }>
      usage?: {
        prompt_tokens: number
        completion_tokens: number
        prompt_tokens_details?: { cached_tokens?: number }
        cache_read_input_tokens?: number
        cache_creation_input_tokens?: number
      }
    }

    const choice = data.choices[0]
    let text = ''
    const toolCalls: ToolCall[] = []

    if (choice.message.content) {
      text = choice.message.content
    }

    const rawReasoning = firstNonBlank(choice.message.reasoning, choice.message.reasoning_content)
    const reasoning = rawReasoning?.trim() ? rawReasoning : undefined
    const providerReasoning =
      choice.message.reasoning_details && choice.message.reasoning_details.length > 0
        ? { type: 'reasoning_details' as const, details: choice.message.reasoning_details }
        : undefined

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
      reasoning,
      reasoningKind: 'provider_reasoning',
      providerReasoning,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: 'stop',
      usage: {
        inputTokens: data.usage?.prompt_tokens || 0,
        outputTokens: data.usage?.completion_tokens || 0,
        cachedReadTokens:
          data.usage?.prompt_tokens_details?.cached_tokens ||
          data.usage?.cache_read_input_tokens ||
          undefined,
        cacheCreationTokens: data.usage?.cache_creation_input_tokens || undefined
      }
    }
  }
}
