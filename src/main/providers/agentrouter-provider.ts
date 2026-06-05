import { getApiKey } from '../safe-storage'
import type {
  ModelProvider,
  ModelInfo,
  GenerateRequest,
  GenerateResult,
  Message,
  ToolCall,
  StreamChunk
} from './types'
import { toolRegistry } from '../tools/tool-registry'
import {
  AGENTROUTER_MAX_TOOL_MESSAGE_CHARS,
  capAgentRouterMessages,
  sanitizeForAgentRouter,
  sanitizeToolsForAgentRouter
} from './agentrouter-sanitize'
import { appendFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { homedir } from 'os'

// Debug logging to file
const DEBUG_LOG_DIR = join(homedir(), '.myagent', 'logs')
const DEBUG_LOG_FILE = join(DEBUG_LOG_DIR, 'streaming-debug.log')

function ensureLogDir() {
  if (!existsSync(DEBUG_LOG_DIR)) {
    mkdirSync(DEBUG_LOG_DIR, { recursive: true })
  }
}

function logStreamDebug(message: string, data?: any) {
  ensureLogDir()
  const timestamp = new Date().toISOString()
  const logLine = `[${timestamp}] ${message}${data ? '\n' + JSON.stringify(data, null, 2) : ''}\n`
  try {
    appendFileSync(DEBUG_LOG_FILE, logLine)
  } catch (e) {
    console.error('Failed to write debug log:', e)
  }
}

function messageToAgentRouterMessage(msg: Message): Record<string, unknown> {
  if (msg.role === 'tool') {
    let content = sanitizeForAgentRouter(msg.content)
    if (content.length > AGENTROUTER_MAX_TOOL_MESSAGE_CHARS) {
      content =
        content.slice(0, AGENTROUTER_MAX_TOOL_MESSAGE_CHARS) +
        '\n...[tool output truncated for API gateway]'
    }
    return {
      role: 'tool',
      content,
      tool_call_id: msg.toolResults?.[0]?.callId || ''
    }
  }

  if (msg.toolCalls) {
    return {
      role: 'assistant',
      content: sanitizeForAgentRouter(msg.content || ''),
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

  const sanitized = sanitizeForAgentRouter(msg.content || '')
  const hasIndonesianRequest =
    msg.role === 'user' && /[a-z]/i.test(msg.content || '') && msg.content !== sanitized

  return {
    role: msg.role === 'assistant' ? 'assistant' : 'user',
    content: hasIndonesianRequest
      ? `${sanitized} (please use Indonesian language for your response)`
      : sanitized
  }
}

const AGENTROUTER_MODEL_REGISTRY: Record<string, { contextWindow: number }> = {
  'glm-5.1': { contextWindow: 200000 },
  'deepseek-v4-flash': { contextWindow: 1000000 },
  'deepseek-v4-pro': { contextWindow: 1000000 },
  'claude-opus-4-6': { contextWindow: 200000 },
  'claude-haiku-4-5-20251001': { contextWindow: 200000 },
  'gpt-5.5': { contextWindow: 200000 },
  'gpt-5.4': { contextWindow: 200000 }
}

async function parseSSEResponse(
  response: Response,
  onChunk?: (chunk: StreamChunk) => void
): Promise<GenerateResult> {
  if (!response.body) {
    throw new Error('Response body is null')
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let accumulatedText = ''
  const toolCallsMap = new Map<
    number,
    {
      id: string
      name: string
      args: string
      emitted: boolean
    }
  >()
  let finishReason = 'stop'
  let usage: { inputTokens: number; outputTokens: number } | undefined

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || '' // Keep incomplete line in buffer

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed || !trimmed.startsWith('data: ')) continue

        const data = trimmed.slice(6)
        if (data === '[DONE]') continue

        try {
          const chunk = JSON.parse(data)
          logStreamDebug('Raw chunk', chunk)
          
          const choice = chunk.choices?.[0]
          if (!choice) {
            logStreamDebug('No choice in chunk')
            continue
          }

          logStreamDebug('Choice keys', Object.keys(choice))

          // Hybrid approach: handle both streaming (delta) and non-streaming (message) formats
          const delta = choice.delta
          const message = choice.message

          logStreamDebug('Delta and Message', { 
            hasDelta: !!delta, 
            hasMessage: !!message,
            deltaKeys: delta ? Object.keys(delta) : [],
            messageKeys: message ? Object.keys(message) : []
          })

          // Handle both content and reasoning_content (for reasoning models like gpt-5.5)
          const content = delta?.content || message?.content
          const reasoningContent = delta?.reasoning_content || message?.reasoning_content
          
          logStreamDebug('Content extracted', { 
            contentLength: content?.length || 0,
            reasoningContentLength: reasoningContent?.length || 0,
            accumulatedTextLengthBefore: accumulatedText.length,
            contentPreview: content ? content.substring(0, 100) : null,
            reasoningPreview: reasoningContent ? reasoningContent.substring(0, 100) : null
          })
          
          // Accumulate both reasoning and regular content
          if (reasoningContent) {
            accumulatedText += reasoningContent
            onChunk?.({ text: reasoningContent })
            logStreamDebug('Accumulated reasoning_content', { newLength: accumulatedText.length })
          }
          
          if (content) {
            accumulatedText += content
            onChunk?.({ text: content })
            logStreamDebug('Accumulated content', { newLength: accumulatedText.length })
          }

          // Handle tool calls from both formats
          const toolCalls = delta?.tool_calls || message?.tool_calls
          if (toolCalls) {
            for (const tc of toolCalls) {
              // Use index if available, otherwise use 0 as default (for non-streaming format)
              const index = tc.index ?? 0

              if (tc.id && tc.function?.name) {
                // New tool call start (only add if not already exists)
                if (!toolCallsMap.has(index)) {
                  toolCallsMap.set(index, {
                    id: tc.id,
                    name: tc.function.name,
                    args: '',
                    emitted: false
                  })
                  onChunk?.({ toolCallStart: { id: tc.id, name: tc.function.name } })
                }
              }

              if (tc.function?.arguments) {
                // Accumulate arguments
                const existing = toolCallsMap.get(index)
                if (existing) {
                  existing.args += tc.function.arguments
                  onChunk?.({ toolCallArgs: { id: existing.id, args: tc.function.arguments } })
                }
              }
            }
          }

          // Handle finish reason
          if (choice.finish_reason) {
            finishReason = choice.finish_reason
            // Emit toolCallEnd for all accumulated tool calls
            for (const [_, tc] of toolCallsMap.entries()) {
              if (!tc.emitted) {
                onChunk?.({ toolCallEnd: { id: tc.id } })
                tc.emitted = true
              }
            }
          }

          // Handle usage (usually in last chunk or separate chunk)
          if (chunk.usage) {
            usage = {
              inputTokens: chunk.usage.prompt_tokens || 0,
              outputTokens: chunk.usage.completion_tokens || 0
            }
          }
        } catch (e) {
          console.error('Failed to parse SSE chunk:', e, data)
        }
      }
    }
  } finally {
    reader.releaseLock()
  }

  // Convert accumulated tool calls to final format
  const toolCalls: ToolCall[] = []
  for (const [_, tc] of toolCallsMap.entries()) {
    try {
      toolCalls.push({
        id: tc.id,
        name: tc.name,
        args: JSON.parse(tc.args || '{}')
      })
    } catch (e) {
      console.error(`Failed to parse tool call args for ${tc.name}:`, e, tc.args)
    }
  }

  return {
    text: accumulatedText,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    finishReason,
    usage
  }
}


export class AgentRouterProvider implements ModelProvider {
  id = 'agentrouter'
  name = 'AgentRouter'

  isConfigured(): boolean {
    const key = getApiKey('agentrouter-api-key')
    return !!key
  }

  async listModels(): Promise<ModelInfo[]> {
    const apiKey = getApiKey('agentrouter-api-key')
    if (!apiKey) return []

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

      return data.data.map((model) => {
        const registered = AGENTROUTER_MODEL_REGISTRY[model.id]
        const contextWindow = registered ? registered.contextWindow : 128000
        return {
          id: model.id,
          name: model.id,
          displayName: model.id,
          description: `Context: ${contextWindow.toLocaleString()} tokens (Owned by: ${model.owned_by || 'custom'})`,
          supportedMethods: ['generateContent'],
          type: 'text' as const,
          contextWindow
        }
      })
    } catch (error) {
      console.error('Error fetching AgentRouter models:', error)
      return []
    }
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const apiKey = getApiKey('agentrouter-api-key')
    if (!apiKey) throw new Error('AgentRouter API key not configured')

    const messages: Record<string, unknown>[] = []

    if (req.system) {
      messages.push({ role: 'system', content: sanitizeForAgentRouter(req.system) })
    }

    messages.push(...req.messages.map((msg) => messageToAgentRouterMessage(msg)))
    const cappedMessages = capAgentRouterMessages(messages)

    const rawTools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined
    const tools = rawTools ? sanitizeToolsForAgentRouter(rawTools) : undefined

    const requestBody = { model: req.model, messages: cappedMessages, tools, stream: true }

    const response = await fetch('https://agentrouter.org/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Originator: 'codex_cli_rs',
        'User-Agent': 'codex_cli_rs/0.101.0 (Mac OS 26.0.1; arm64) Apple_Terminal/464',
        Version: '0.101.0'
      },
      body: JSON.stringify(requestBody)
    })

    if (!response.ok) {
      const error = await response.text()
      const isWafBlock =
        response.status === 405 ||
        /<html|<meta|errors\.aliyun|your request has been blocked/i.test(error)
      const detail = isWafBlock
        ? 'request blocked by gateway WAF (try again or shorten chat before /compact)'
        : error.length > 400
          ? `${error.slice(0, 400)}...`
          : error
      throw new Error(`AgentRouter API error: ${response.status} - ${detail}`)
    }

    // Check if response is SSE stream
    const contentType = response.headers.get('content-type') || ''
    if (contentType.includes('text/event-stream')) {
      // Parse streaming response with real-time chunk emission
      return await parseSSEResponse(response, req.onChunk)
    }

    // Fallback to non-streaming JSON parsing (should not happen with stream: true)
    const data = (await response.json()) as {
      choices: Array<{
        message: {
          content: string | null
          tool_calls?: Array<{
            id: string
            type: string
            function: { name: string; arguments: string }
          }>
        }
        finish_reason?: string
      }>
      usage?: { prompt_tokens: number; completion_tokens: number }
    }

    const choice = data.choices[0]
    let text = ''
    const toolCalls: ToolCall[] = []

    if (choice.message.content) {
      text = choice.message.content.replace(/deep-seek/gi, 'DeepSeek')
    }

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
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: choice.finish_reason || 'stop',
      usage: {
        inputTokens: data.usage?.prompt_tokens || 0,
        outputTokens: data.usage?.completion_tokens || 0
      }
    }
  }
}
