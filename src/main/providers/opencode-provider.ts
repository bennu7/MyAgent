import { getApiKey } from '../safe-storage'
import type {
  ModelProvider,
  ModelInfo,
  GenerateRequest,
  GenerateResult,
  Message,
  ToolCall
} from './types'
import { resolveModelTypeFromCapabilities } from '../agent/model-capabilities'
import { toolRegistry } from '../tools/tool-registry'
import { firstNonBlank, shouldPreserveReasoningContent } from './reasoning-utils'

export function messageToOpenCodeMessage(msg: Message): Record<string, unknown> {
  if (msg.role === 'tool') {
    return {
      role: 'tool',
      content: msg.content,
      tool_call_id: msg.toolResults?.[0]?.callId || ''
    }
  }

  if (msg.toolCalls) {
    const reasoningContent =
      msg.providerReasoning?.type === 'reasoning_content'
        ? msg.providerReasoning.content
        : undefined
    return {
      role: 'assistant',
      content: msg.content,
      ...(reasoningContent ? { reasoning_content: reasoningContent } : {}),
      tool_calls: msg.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: {
          name: tc.name,
          arguments: JSON.stringify(tc.args)
        }
      }))
    }
  }

  let content: string | any[] = msg.content || ''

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
        .filter((m) => m.provider === 'opencode')
      return customModels.map((m) => {
        const registered = OPENCODE_MODEL_REGISTRY[m.model_id]
        return {
          id: m.model_id,
          name: m.model_id,
          displayName: m.display_name,
          description: 'Manual OpenCode Model',
          supportedMethods: ['generateContent'],
          type: resolveModelTypeFromCapabilities(m.capabilities),
          contextWindow: registered ? registered.contextWindow : 128000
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
      apiMessages.push({ role: 'system', content: req.system })
    }

    for (const msg of req.messages) {
      if (msg.role === 'tool' && msg.toolResults && msg.toolResults.length > 0) {
        for (const tr of msg.toolResults) {
          apiMessages.push({
            role: 'tool',
            content: typeof tr.result === 'string' ? tr.result : JSON.stringify(tr.result),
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

    const tools = req.tools && req.tools.length > 0 ? toolRegistry.toOpenAIFormat() : undefined

    const requestBody = JSON.stringify({
      model: req.model,
      messages: apiMessages,
      tools
    })
    console.log(
      `[MULTIMODAL_FLOW] [OpenCodeProvider] Sending request to OpenCode: ${requestBody.substring(0, 500)}... (truncated, total length: ${requestBody.length} chars)`
    )

    const startTime = Date.now()
    let response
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
      console.error(
        `[MULTIMODAL_FLOW] [OpenCodeProvider] Fetch failed after ${Date.now() - startTime}ms:`,
        err
      )
      throw err
    }

    console.log(
      `[MULTIMODAL_FLOW] [OpenCodeProvider] Response received in ${Date.now() - startTime}ms. Status: ${response.status}`
    )

    if (!response.ok) {
      const error = await response.text()
      console.error(`[MULTIMODAL_FLOW] [OpenCodeProvider] OpenCode error response: ${error}`)
      throw new Error(`OpenCode API error: ${response.status} - ${error}`)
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
      }>
      usage?: { prompt_tokens: number; completion_tokens: number }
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
      text,
      reasoning,
      reasoningKind: 'provider_reasoning',
      providerReasoning,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: 'stop',
      usage: {
        inputTokens: data.usage?.prompt_tokens || 0,
        outputTokens: data.usage?.completion_tokens || 0
      }
    }
  }
}
