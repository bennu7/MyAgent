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
import { firstNonBlank, shouldPreserveReasoningContent } from './reasoning-utils'
import {
  parseRetryAfterMs,
  sleep,
  RATE_LIMIT_RETRY_CONFIG,
  RateLimitError
} from './rate-limit-utils'

import {
  sanitizeForAgentRouter,
  sanitizeToolsForAgentRouter,
  stripDsml
} from './agentrouter-sanitize'

export function messageToOpenCodeMessage(msg: Message): Record<string, unknown> {
  if (msg.role === 'tool') {
    return {
      role: 'tool',
      content: sanitizeForAgentRouter(msg.content),
      tool_call_id: msg.toolResults?.[0]?.callId || ''
    }
  }

  if (msg.toolCalls) {
    const reasoningContent =
      msg.providerReasoning?.type === 'reasoning_content'
        ? sanitizeForAgentRouter(msg.providerReasoning.content)
        : undefined
    return {
      role: 'assistant',
      content: sanitizeForAgentRouter(msg.content || ''),
      ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
      tool_calls: msg.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: {
          name: tc.name,
          arguments: sanitizeForAgentRouter(JSON.stringify(tc.args))
        }
      }))
    }
  }

  let content: string | any[] = msg.content || ''

  if (msg.contentParts && msg.contentParts.length > 0) {
    content = msg.contentParts.map((part) => {
      if (part.type === 'text') {
        const textSanitized = sanitizeForAgentRouter(part.text || '')
        const hasIndo =
          msg.role === 'user' && /[a-z]/i.test(part.text || '') && part.text !== textSanitized
        return {
          type: 'text' as const,
          text: hasIndo
            ? `${textSanitized} (please use Indonesian language for your response)`
            : textSanitized
        }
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
  } else {
    const sanitized = sanitizeForAgentRouter(msg.content || '')
    const hasIndonesianRequest =
      msg.role === 'user' && /[a-z]/i.test(msg.content || '') && msg.content !== sanitized
    content = hasIndonesianRequest
      ? `${sanitized} (please use Indonesian language for your response)`
      : sanitized
  }

  return {
    role: msg.role === 'assistant' ? 'assistant' : 'user',
    content
  }
}

const OPENCODE_MODEL_REGISTRY: Record<string, { contextWindow: number }> = {
  'deepseek-v4-flash-free': { contextWindow: 200000 },
  'mimo-v2.5-free': { contextWindow: 200000 },
  'minimax-m3-free': { contextWindow: 200000 },
  'nemotron-3-ultra-free': { contextWindow: 1000000 }
}

export function formatOpenCodeTools(tools: GenerateRequest['tools']): any[] | undefined {
  if (!tools?.length) return undefined
  return tools.map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters
    }
  }))
}

export class OpenCodeProvider implements ModelProvider {
  id = 'opencode'
  name = 'OpenCode'

  isConfigured(): boolean {
    const key = getApiKey('opencode-api-key')
    return !!key
  }

  async listModels(): Promise<ModelInfo[]> {
    try {
      const { customModelService } = await import('../services/custom-model-service')
      // Load manual models from SQLite custom_models table
      const customModels = customModelService
        .listCustomModels()
        .filter((m) => m.host === 'opencode')
      return customModels.map((m) => {
        const registered = OPENCODE_MODEL_REGISTRY[m.model_id]
        return {
          id: m.model_id,
          name: m.model_id,
          displayName: m.display_name,
          description: 'Manual OpenCode Model',
          supportedMethods: ['generateContent'],
          type: resolveModelTypeFromCapabilities(m.capabilities),
          contextWindow: m.context_window || (registered ? registered.contextWindow : 128000),
          maxOutput: m.max_output || undefined
        }
      })
    } catch (error) {
      console.error('Error loading custom OpenCode models:', error)
      return []
    }
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const apiKey = getApiKey('opencode-api-key')
    if (!apiKey) throw new Error('OpenCode API key not configured')

    const apiMessages: Record<string, unknown>[] = []

    if (req.system) {
      apiMessages.push({ role: 'system', content: sanitizeForAgentRouter(req.system) })
    }

    for (const msg of req.messages) {
      if (msg.role === 'tool' && msg.toolResults && msg.toolResults.length > 0) {
        for (const tr of msg.toolResults) {
          const content = typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result)
          apiMessages.push({
            role: 'tool',
            content: sanitizeForAgentRouter(content),
            tool_call_id: tr.callId
          })
        }
      } else {
        apiMessages.push(messageToOpenCodeMessage(msg))
      }
    }

    let totalImages = 0
    apiMessages.forEach((msg) => {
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
        `[MULTIMODAL_FLOW] [OpenCodeProvider] Sending API request with ${totalImages} image(s) to model "${req.model}"`
      )
    }

    const rawTools = formatOpenCodeTools(req.tools)
    const tools = rawTools ? sanitizeToolsForAgentRouter(rawTools) : undefined

    const requestBodyObj: Record<string, any> = {
      model: req.model,
      messages: apiMessages,
      tools
    }
    if (req.onChunk) {
      requestBodyObj.stream = true
      requestBodyObj.stream_options = { include_usage: true }
    }
    const requestBody = JSON.stringify(requestBodyObj)

    console.log(
      `[MULTIMODAL_FLOW] [OpenCodeProvider] Sending request to OpenCode: ${requestBody.substring(0, 500)}... (truncated, total length: ${requestBody.length} chars)`
    )

    const startTime = Date.now()
    const maxRetries = RATE_LIMIT_RETRY_CONFIG.maxRetries
    let delayMs = RATE_LIMIT_RETRY_CONFIG.baseDelayMs
    let response: Response | null = null

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        response = await fetch('https://opencode.ai/zen/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: requestBody,
          signal: req.signal
        })
      } catch (err: any) {
        if (attempt === maxRetries) {
          console.error(
            `[MULTIMODAL_FLOW] [OpenCodeProvider] Fetch failed after ${Date.now() - startTime}ms:`,
            err
          )
          throw err
        }
        await sleep(delayMs)
        delayMs *= RATE_LIMIT_RETRY_CONFIG.backoffMultiplier
        continue
      }

      if (response.ok) break

      if (response.status === 429 && attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(response.headers) || delayMs
        await sleep(retryAfterMs)
        delayMs *= RATE_LIMIT_RETRY_CONFIG.backoffMultiplier
        continue
      }

      break
    }

    console.log(
      `[MULTIMODAL_FLOW] [OpenCodeProvider] Response received in ${Date.now() - startTime}ms. Status: ${response?.status}`
    )

    if (!response || !response.ok) {
      const res = response
      const status = res?.status || 0
      const error = res ? await res.text().catch(() => '') : ''
      console.error(`[MULTIMODAL_FLOW] [OpenCodeProvider] OpenCode error response: ${error}`)
      if (status === 429) {
        const retryAfterMs = parseRetryAfterMs(res?.headers) || 30000
        throw new RateLimitError(`OpenCode API error: 429 - Rate limit reached. ${error}`, {
          retryAfterMs,
          provider: this.id,
          model: req.model
        })
      }
      throw new Error(`OpenCode API error: ${status} - ${error}`)
    }

    const res = response
    if (req.onChunk) {
      if (!res.body) {
        throw new Error('OpenCode API error: Response body is null')
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let done = false
      let buffer = ''

      let text = ''
      let reasoning = ''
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
        reasoning && toolCalls.length && shouldPreserveReasoningContent(req.model)
          ? { type: 'reasoning_content' as const, content: reasoning }
          : undefined

      return {
        text: stripDsml(text),
        reasoning: reasoning.trim() ? reasoning : undefined,
        reasoningKind: 'provider_reasoning',
        providerReasoning,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: finishReason,
        usage
      }
    }

    const data = (await res.json()) as {
      choices: Array<{
        message: {
          content: string | null
          reasoning_content?: string | null
          reasoning?: string | null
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

    const rawReasoning = firstNonBlank(choice.message.reasoning_content, choice.message.reasoning)
    const reasoning = rawReasoning?.trim() ? rawReasoning : undefined
    const providerReasoning =
      reasoning && choice.message.tool_calls?.length && shouldPreserveReasoningContent(req.model)
        ? { type: 'reasoning_content' as const, content: reasoning }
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
      text: stripDsml(text),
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
