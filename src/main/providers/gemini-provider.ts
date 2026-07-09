import https from 'https'
import { GoogleGenAI } from '@google/genai'
import type { Content } from '@google/genai'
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
import {
  isRateLimitError,
  sleep,
  RATE_LIMIT_RETRY_CONFIG,
  RateLimitError
} from './rate-limit-utils'

const CURATED_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.0-flash-preview',
  'gemini-3.1-flash-preview',
  'gemini-3.1-pro-preview',
  'gemini-2.0-pro-vision'
]

const EXCLUDE_PATTERNS = ['tts', 'veo', 'imagen', 'embedding', 'audio', 'mistral', 'llama']

export function supportsGeminiThoughtSummaries(model: string): boolean {
  return /gemini-(?:2\.5|3(?:\.|[-]))/i.test(model)
}

function shouldExcludeModel(modelName: string): boolean {
  return EXCLUDE_PATTERNS.some((pattern) => modelName.toLowerCase().includes(pattern))
}

function fetchModelsViaRest(apiKey: string): Promise<ModelInfo[]> {
  return new Promise((resolve, reject) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
    https
      .get(url, (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data)
            if (parsed.models) {
              const filtered = parsed.models
                .filter((m: any) => {
                  const modelName = m.name?.replace('models/', '') || ''
                  if (shouldExcludeModel(modelName)) return false
                  const isCurated = CURATED_MODELS.some(
                    (c) => modelName.includes(c) || c.includes(modelName)
                  )
                  return isCurated && m.supportedGenerationMethods?.includes('generateContent')
                })
                .map((m: any) => {
                  const modelName = m.name || ''
                  const id = modelName.replace('models/', '')
                  return {
                    id,
                    name: id,
                    displayName: id,
                    description: m.description || '',
                    supportedMethods: m.supportedGenerationMethods || [],
                    type:
                      id.includes('gemini') || id.includes('vision')
                        ? ('vision' as const)
                        : ('text' as const),
                    contextWindow:
                      m.inputTokenLimit ||
                      (id.includes('pro') || id.includes('1.5-pro') || id.includes('3.1-pro')
                        ? 2097152
                        : 1048576)
                  }
                })
                .sort((a: any, b: any) => {
                  const aIdx = CURATED_MODELS.findIndex((c) => a.id.includes(c) || c.includes(a.id))
                  const bIdx = CURATED_MODELS.findIndex((c) => b.id.includes(c) || c.includes(b.id))
                  return aIdx - bIdx
                })
              resolve(filtered)
            } else {
              reject(new Error('Invalid response from Gemini API'))
            }
          } catch (e) {
            console.error('Error parsing API response:', e)
            reject(e)
          }
        })
      })
      .on('error', (err) => {
        console.error('API request error:', err)
        reject(err)
      })
  })
}

export function messageToGeminiContent(msg: Message): Content {
  // Gemini only supports 'user' and 'model' roles
  // Tool results are sent as 'user' role with functionResponse
  const role = msg.role === 'assistant' ? 'model' : 'user'
  const parts: any[] = []

  if (msg.contentParts && msg.contentParts.length > 0) {
    for (const part of msg.contentParts) {
      if (part.type === 'text') {
        parts.push({ text: part.text })
      } else if (part.type === 'image') {
        parts.push({
          inlineData: {
            mimeType: part.mimeType,
            data: part.data
          }
        })
      }
    }
  } else if (msg.content) {
    parts.push({ text: msg.content })
  }

  if (msg.toolCalls) {
    parts.push(
      ...msg.toolCalls.map((tc) => ({
        functionCall: {
          name: tc.name,
          args: tc.args
        }
      }))
    )
  }

  if (msg.toolResults) {
    parts.push(
      ...msg.toolResults.map((tr) => ({
        functionResponse: {
          name: tr.name,
          response: tr.result
        }
      }))
    )
  }

  return { role: role as 'user' | 'model', parts }
}

export class GeminiProvider implements ModelProvider {
  id = 'gemini'
  name = 'Google Gemini'
  private client: GoogleGenAI | null = null

  isConfigured(): boolean {
    return !!getApiKey()
  }

  private getClient(): GoogleGenAI {
    if (!this.client) {
      const apiKey = getApiKey()
      if (!apiKey) throw new Error('Gemini API key not configured')
      this.client = new GoogleGenAI({ apiKey })
    }
    return this.client
  }

  async listModels(): Promise<ModelInfo[]> {
    let manualModels: ModelInfo[] = []
    try {
      const { customModelService } = await import('../services/custom-model-service')
      const customModels = customModelService.listCustomModels().filter((m) => m.host === 'gemini')
      manualModels = customModels.map((m) => ({
        id: m.model_id,
        name: m.model_id,
        displayName: m.display_name,
        description: 'Manual Gemini Model',
        supportedMethods: ['generateContent'],
        type: resolveModelTypeFromCapabilities(m.capabilities),
        contextWindow: m.context_window || 1000000,
        maxOutput: m.max_output || undefined
      }))
    } catch (error) {
      console.error('Error loading custom Gemini models:', error)
    }

    const apiKey = getApiKey()
    if (!apiKey) return manualModels
    try {
      const fetched = await fetchModelsViaRest(apiKey)
      const manualIds = new Set(manualModels.map((m) => m.id))
      const uniqueFetched = fetched.filter((m) => !manualIds.has(m.id))
      return [...manualModels, ...uniqueFetched]
    } catch (error) {
      console.error('Error fetching dynamic Gemini models:', error)
      return manualModels
    }
  }

  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const client = this.getClient()
    const contents = req.messages.map((msg) => messageToGeminiContent(msg))

    let totalImages = 0
    contents.forEach((c) => {
      c.parts?.forEach((part) => {
        if ('inlineData' in part) {
          totalImages++
        }
      })
    })
    if (totalImages > 0) {
      console.log(
        `[MULTIMODAL_FLOW] [GeminiProvider] Sending API request with ${totalImages} image(s) to model "${req.model}"`
      )
    }

    const tools = req.tools && req.tools.length > 0 ? toolRegistry.toGeminiFormat() : undefined

    let response: any = null
    const maxRetries = RATE_LIMIT_RETRY_CONFIG.maxRetries
    let delayMs = RATE_LIMIT_RETRY_CONFIG.baseDelayMs

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        response = await client.models.generateContent({
          model: req.model,
          contents,
          config: {
            abortSignal: req.signal,
            systemInstruction: req.system,
            tools,
            ...(supportsGeminiThoughtSummaries(req.model)
              ? { thinkingConfig: { includeThoughts: true } }
              : {})
          }
        })
        break
      } catch (err: any) {
        if (isRateLimitError(err)) {
          if (attempt < maxRetries) {
            await sleep(delayMs)
            delayMs *= RATE_LIMIT_RETRY_CONFIG.backoffMultiplier
            continue
          }
          throw new RateLimitError(
            `Gemini API error: 429 - Rate limit/quota reached. ${err.message || String(err)}`,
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

    const candidate = response.candidates?.[0]
    const content = candidate?.content

    let text = ''
    let reasoning = ''
    const toolCalls: ToolCall[] = []

    if (content?.parts) {
      for (const part of content.parts) {
        const typedPart = part as { text?: string; thought?: boolean; functionCall?: any }
        if (typedPart.text) {
          // Gemini marks chain-of-thought segments with `thought: true` when the
          // model is configured with includeThoughts. Route those to reasoning.
          if (typedPart.thought) {
            reasoning += typedPart.text
          } else {
            text += typedPart.text
          }
        }
        if (typedPart.functionCall) {
          const fc = typedPart.functionCall
          toolCalls.push({
            id: Math.random().toString(36).slice(2),
            name: fc.name,
            args: fc.args || {}
          })
        }
      }
    }

    return {
      text,
      reasoning: reasoning.trim() ? reasoning : undefined,
      reasoningKind: 'provider_summary',
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      finishReason: candidate?.finishReason || 'unknown',
      usage: {
        inputTokens: response.usageMetadata?.promptTokenCount || 0,
        outputTokens: response.usageMetadata?.candidatesTokenCount || 0
      }
    }
  }
}
