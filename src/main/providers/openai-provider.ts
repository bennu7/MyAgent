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
import { firstNonBlank } from './reasoning-utils'

const CURATED_MODELS = ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'o1-mini']

function messageToOpenAIMessages(msg: Message): OpenAI.ChatCompletionMessageParam[] {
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

  return [
    {
      role: msg.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: msg.content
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
    return CURATED_MODELS.map((id) => ({
      id,
      name: id,
      displayName: id,
      description: `Context: ${(limits[id] || 128000).toLocaleString()} tokens`,
      supportedMethods: ['generateContent'],
      type: 'text' as const,
      contextWindow: limits[id] || 128000
    }))
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const client = this.getClient()
    const messages: OpenAI.ChatCompletionMessageParam[] = []

    if (req.system) {
      messages.push({ role: 'system', content: req.system })
    }

    messages.push(...req.messages.flatMap((msg) => messageToOpenAIMessages(msg)))

    const tools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined

    const response = await client.chat.completions.create(
      {
        model: req.model,
        messages,
        tools
      },
      { signal: req.signal }
    )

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
        outputTokens: response.usage?.completion_tokens || 0
      }
    }
  }
}
