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
import { tokenManager } from '../services/token-manager'
import {
  AGENTROUTER_MAX_TOOL_MESSAGE_CHARS,
  capAgentRouterMessages,
  sanitizeForAgentRouter,
  sanitizeToolsForAgentRouter,
  stripDsml
} from './agentrouter-sanitize'
import { firstNonBlank, shouldPreserveReasoningContent } from './reasoning-utils'

const MAX_GENERATE_RETRIES = 1
const DEFAULT_RATE_LIMIT_RETRY_MS = 3000
const MAX_RATE_LIMIT_RETRY_MS = 15000

export function messageToAgentRouterMessages(msg: Message): Record<string, unknown>[] {
  if (msg.role === 'tool') {
    if (msg.toolResults && msg.toolResults.length > 0) {
      return msg.toolResults.map((tr) => {
        let content = typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result)
        content = sanitizeForAgentRouter(content)
        if (content.length > AGENTROUTER_MAX_TOOL_MESSAGE_CHARS) {
          content =
            content.slice(0, AGENTROUTER_MAX_TOOL_MESSAGE_CHARS) +
            '\n...[tool output truncated for API gateway]'
        }
        return {
          role: 'tool',
          content,
          tool_call_id: tr.callId
        }
      })
    } else {
      let content = sanitizeForAgentRouter(msg.content)
      if (content.length > AGENTROUTER_MAX_TOOL_MESSAGE_CHARS) {
        content =
          content.slice(0, AGENTROUTER_MAX_TOOL_MESSAGE_CHARS) +
          '\n...[tool output truncated for API gateway]'
      }
      return [
        {
          role: 'tool',
          content,
          tool_call_id: ''
        }
      ]
    }
  }

  if (msg.toolCalls) {
    const reasoningContent =
      msg.providerReasoning?.type === 'reasoning_content'
        ? sanitizeForAgentRouter(msg.providerReasoning.content)
        : undefined
    return [
      {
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
    ]
  }

  let content: string | any[] = msg.content || ''

  if (msg.contentParts && msg.contentParts.length > 0) {
    content = msg.contentParts.map((part) => {
      if (part.type === 'text') {
        const textSanitized = sanitizeForAgentRouter(part.text || '')
        const hasIndo =
          msg.role === 'user' && /[a-z]/i.test(part.text || '') && part.text !== textSanitized
        return {
          type: 'text',
          text: hasIndo
            ? `${textSanitized} (please use Indonesian language for your response)`
            : textSanitized
        }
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
  } else {
    const sanitized = sanitizeForAgentRouter(msg.content || '')
    const hasIndonesianRequest =
      msg.role === 'user' && /[a-z]/i.test(msg.content || '') && msg.content !== sanitized
    content = hasIndonesianRequest
      ? `${sanitized} (please use Indonesian language for your response)`
      : sanitized
  }

  return [
    {
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content
    }
  ]
}

const AGENTROUTER_MODEL_REGISTRY: Record<string, { contextWindow: number; maxOutput?: number }> = {
  'glm-5.1': { contextWindow: 200000, maxOutput: 128000 },
  'glm-5.2': { contextWindow: 200000, maxOutput: 128000 },
  'deepseek-v4-flash': { contextWindow: 1000000, maxOutput: 128000 },
  'deepseek-v4-pro': { contextWindow: 1000000, maxOutput: 384000 },
  'claude-sonnet-4-5': { contextWindow: 200000, maxOutput: 64000 },
  'claude-sonnet-4-6': { contextWindow: 200000, maxOutput: 64000 },
  'claude-opus-4-6': { contextWindow: 200000, maxOutput: 128000 },
  'claude-opus-4-7': { contextWindow: 200000, maxOutput: 128000 },
  'claude-opus-4-8': { contextWindow: 200000, maxOutput: 128000 },
  'claude-haiku-4-5-20251001': { contextWindow: 200000, maxOutput: 64000 },
  'gpt-5.5': { contextWindow: 1050000, maxOutput: 128000 },
  'gpt-5.4': { contextWindow: 1050000, maxOutput: 128000 }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function parseRetryAfterMs(headers: Headers): number | null {
  const value = headers.get('retry-after')
  if (!value) return null

  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(MAX_RATE_LIMIT_RETRY_MS, Math.floor(seconds * 1000))
  }

  const dateMs = Date.parse(value)
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - Date.now()
    if (delta > 0) {
      return Math.min(MAX_RATE_LIMIT_RETRY_MS, delta)
    }
  }

  return null
}

function summarizeApiError(raw: string): string {
  const compact = raw.trim()
  if (!compact) return 'Unknown API error'

  try {
    const parsed = JSON.parse(compact) as {
      error?: { message?: string; code?: string; type?: string }
      message?: string
    }

    const message = parsed.error?.message || parsed.message
    if (message) return String(message)
  } catch {
    // fall through
  }

  return compact.length > 400 ? `${compact.slice(0, 400)}...` : compact
}

export class AgentRouterProvider implements ModelProvider {
  id = 'agentrouter'
  name = 'AgentRouter'

  isConfigured(): boolean {
    const key = getApiKey('agentrouter-api-key')
    return !!key
  }

  async listModels(): Promise<ModelInfo[]> {
    let manualModels: ModelInfo[] = []
    try {
      const { customModelService } = await import('../services/custom-model-service')
      const customModels = customModelService
        .listCustomModels()
        .filter((m) => m.provider === 'agentrouter')
      manualModels = customModels.map((m) => ({
        id: m.model_id,
        name: m.model_id,
        displayName: m.display_name,
        description: 'Manual AgentRouter Model',
        supportedMethods: ['generateContent'],
        type: resolveModelTypeFromCapabilities(m.capabilities),
        contextWindow: m.context_window || 128000
      }))
    } catch (error) {
      console.error('Error loading custom AgentRouter models:', error)
    }

    const apiKey = getApiKey('agentrouter-api-key')
    if (!apiKey) return manualModels

    try {
      const response = await fetch('https://agentrouter.org/v1/models', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Originator: 'codex_cli_rs',
          'User-Agent': 'codex_cli_rs/0.101.0 (Mac OS 26.0.1; arm64) Apple_Terminal/464',
          Version: '0.101.0'
        }
      })

      if (!response.ok) {
        const errorText = await response.text().catch(() => '')
        throw new Error(
          `Failed to fetch AgentRouter models: ${response.status} ${response.statusText} - ${errorText}`
        )
      }

      const data = (await response.json()) as {
        data: Array<{
          id: string
          object: string
          owned_by?: string
        }>
      }

      const fetched = data.data.map((model) => {
        const registered = AGENTROUTER_MODEL_REGISTRY[model.id]
        const contextWindow = registered ? registered.contextWindow : 128000
        const maxOutput = registered ? registered.maxOutput : undefined
        return {
          id: model.id,
          name: model.id,
          displayName: model.id,
          description: `Context: ${contextWindow.toLocaleString()} tokens (Owned by: ${model.owned_by || 'custom'})`,
          supportedMethods: ['generateContent'],
          type: 'text' as const, // default text from API listing, fallback heuristic will handle vision if applicable
          contextWindow,
          maxOutput
        }
      })

      const manualIds = new Set(manualModels.map((m) => m.id))
      const uniqueFetched = fetched.filter((m) => !manualIds.has(m.id))

      return [...manualModels, ...uniqueFetched]
    } catch (error) {
      console.error('Error fetching AgentRouter models:', error)
      return manualModels
    }
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const apiKey = getApiKey('agentrouter-api-key')
    if (!apiKey) throw new Error('AgentRouter API key not configured')

    const messages: Record<string, unknown>[] = []

    if (req.system) {
      messages.push({ role: 'system', content: sanitizeForAgentRouter(req.system) })
    }

    messages.push(...req.messages.flatMap((msg) => messageToAgentRouterMessages(msg)))
    const cappedMessages = capAgentRouterMessages(messages)

    let totalImages = 0
    cappedMessages.forEach((msg) => {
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
        `[MULTIMODAL_FLOW] [AgentRouterProvider] Sending API request with ${totalImages} image(s) to model "${req.model}"`
      )
    }

    const rawTools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined
    const tools = rawTools ? sanitizeToolsForAgentRouter(rawTools) : undefined

    const requestBody: Record<string, any> = { model: req.model, messages: cappedMessages, tools }
    if (req.onChunk) {
      requestBody.stream = true
      requestBody.stream_options = { include_usage: true }
    }

    // Hitung max_tokens jika model memiliki batas maxOutput terdaftar
    const modelInfo = AGENTROUTER_MODEL_REGISTRY[req.model]
    if (modelInfo && modelInfo.maxOutput !== undefined) {
      const SAFETY_BUFFER = 4096
      const SAFETY_MARGIN = 0.05
      const inputTokens = tokenManager.estimateRequestTokens({
        system: req.system,
        messages: req.messages,
        tools: req.tools
      })
      const conservativeInput = Math.ceil(inputTokens * (1 + SAFETY_MARGIN))
      const availableForOutput = modelInfo.contextWindow - conservativeInput - SAFETY_BUFFER
      const effectiveMaxOutput = Math.min(modelInfo.maxOutput, availableForOutput)
      const maxTokens = Math.max(256, effectiveMaxOutput)

      requestBody.max_tokens = maxTokens
    }

    let response: Response | null = null
    let lastErrorText = ''

    for (let attempt = 0; attempt <= MAX_GENERATE_RETRIES; attempt++) {
      response = await fetch('https://agentrouter.org/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Originator: 'codex_cli_rs',
          'User-Agent': 'codex_cli_rs/0.101.0 (Mac OS 26.0.1; arm64) Apple_Terminal/464',
          Version: '0.101.0'
        },
        body: JSON.stringify(requestBody),
        signal: req.signal
      })

      if (response.ok) break

      lastErrorText = await response.text().catch(() => '')

      if (response.status === 429 && attempt < MAX_GENERATE_RETRIES) {
        const retryAfterMs = parseRetryAfterMs(response.headers) || DEFAULT_RATE_LIMIT_RETRY_MS
        await sleep(retryAfterMs)
        continue
      }

      break
    }

    if (!response || !response.ok) {
      const status = response?.status || 0
      const isWafBlock =
        status === 405 ||
        /<html|<meta|errors\.aliyun|your request has been blocked/i.test(lastErrorText)

      if (status === 429) {
        throw new Error(
          'AgentRouter API error: 429 - Rate limit reached (max 20 requests/min). Please wait 30-60 seconds, then retry or switch provider/model for now.'
        )
      }

      const detail = isWafBlock
        ? 'request blocked by gateway WAF (try again or shorten chat before /compact)'
        : summarizeApiError(lastErrorText)
      throw new Error(`AgentRouter API error: ${status} - ${detail}`)
    }

    if (req.onChunk) {
      if (!response.body) {
        throw new Error('AgentRouter API error: Response body is null')
      }

      const reader = response.body.getReader()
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
                  for (const tc of delta.tool_calls) {
                    const idx = tc.index
                    if (idx !== undefined) {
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
                    }
                  }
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

      const shouldPreserveReasoning =
        Boolean(reasoning && toolCalls.length) && shouldPreserveReasoningContent(req.model)

      return {
        text: stripDsml(text.replace(/deep-seek/gi, 'DeepSeek')),
        reasoning: reasoning.trim() ? reasoning.replace(/deep-seek/gi, 'DeepSeek') : undefined,
        reasoningKind: 'provider_reasoning',
        providerReasoning: shouldPreserveReasoning
          ? { type: 'reasoning_content', content: reasoning }
          : undefined,
        toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
        finishReason: finishReason,
        usage
      }
    }

    const data = (await response.json()) as {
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
        finish_reason?: string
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
      text = stripDsml(choice.message.content.replace(/deep-seek/gi, 'DeepSeek'))
    }

    const rawReasoning = firstNonBlank(choice.message.reasoning_content, choice.message.reasoning)
    const reasoning = rawReasoning?.trim()
      ? rawReasoning.replace(/deep-seek/gi, 'DeepSeek')
      : undefined
    const shouldPreserveReasoning =
      Boolean(reasoning && choice.message.tool_calls?.length) &&
      shouldPreserveReasoningContent(req.model)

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
      providerReasoning: shouldPreserveReasoning
        ? { type: 'reasoning_content', content: reasoning! }
        : undefined,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: choice.finish_reason || 'stop',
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
