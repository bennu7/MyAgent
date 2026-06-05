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
import {
  AGENTROUTER_MAX_TOOL_MESSAGE_CHARS,
  capAgentRouterMessages,
  sanitizeForAgentRouter,
  sanitizeToolsForAgentRouter
} from './agentrouter-sanitize'

function messageToAgentRouterMessages(msg: Message): Record<string, unknown>[] {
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
    return [
      {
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
    ]
  }

  const sanitized = sanitizeForAgentRouter(msg.content || '')
  const hasIndonesianRequest =
    msg.role === 'user' && /[a-z]/i.test(msg.content || '') && msg.content !== sanitized

  return [
    {
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: hasIndonesianRequest
        ? `${sanitized} (please use Indonesian language for your response)`
        : sanitized
    }
  ]
}

const AGENTROUTER_MODEL_REGISTRY: Record<string, { contextWindow: number }> = {
  'glm-5.1': { contextWindow: 200000 },
  'deepseek-v4-flash': { contextWindow: 1000000 },
  'deepseek-v4-pro': { contextWindow: 1000000 },
  'claude-opus-4-6': { contextWindow: 200000 },
  'claude-opus-4-7': { contextWindow: 200000 },
  'claude-opus-4-8': { contextWindow: 200000 },
  'claude-haiku-4-5-20251001': { contextWindow: 200000 }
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

    messages.push(...req.messages.flatMap((msg) => messageToAgentRouterMessages(msg)))
    const cappedMessages = capAgentRouterMessages(messages)

    const rawTools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined
    const tools = rawTools ? sanitizeToolsForAgentRouter(rawTools) : undefined

    const requestBody = { model: req.model, messages: cappedMessages, tools }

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
