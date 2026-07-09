import type { ModelProvider, ModelInfo } from './types'
import { GeminiProvider } from './gemini-provider'
import { OpenAIProvider } from './openai-provider'
import { OpenRouterProvider } from './openrouter-provider'
import { OpenCodeProvider } from './opencode-provider'
import { AgentRouterProvider } from './agentrouter-provider'
import { OpenAICompatibleProvider } from './openai-compatible-provider'

import { customModelService } from '../services/custom-model-service'
import { customProviderService } from '../services/custom-provider-service'

class ProviderGateway {
  private providers: Map<string, ModelProvider> = new Map()
  private modelToProvider: Map<string, string> = new Map()

  constructor() {
    const providers = [
      new GeminiProvider(),
      new OpenAIProvider(),
      new OpenRouterProvider(),
      new OpenCodeProvider(),
      new AgentRouterProvider()
    ]
    const ids: string[] = []
    for (const p of providers) {
      try {
        this.registerProvider(p)
        ids.push(p.id)
      } catch (error) {
        console.error(`Failed to register ${p.name}:`, error)
      }
    }
    console.log(`[gateway] Registered ${ids.length} providers: ${ids.join(', ')}`)
  }

  async init(): Promise<void> {
    this.registerCustomProviders()

    // Load provider models
    for (const provider of this.providers.values()) {
      try {
        if (provider.isConfigured()) {
          const models = await provider.listModels()
          models.forEach((m) => this.modelToProvider.set(m.id, provider.id))
        }
      } catch (error) {
        console.error(`Error initializing models for ${provider.id}:`, error)
      }
    }

    // Load custom models
    try {
      const customModels = customModelService.listCustomModels()
      customModels.forEach((m) => this.modelToProvider.set(m.model_id, m.host))
    } catch (error) {
      console.error('[gateway] Error loading custom models:', error)
    }
  }

  registerProvider(provider: ModelProvider): void {
    this.providers.set(provider.id, provider)
  }

  unregisterProvider(id: string): void {
    this.providers.delete(id)
    for (const [modelId, providerId] of this.modelToProvider.entries()) {
      if (providerId === id) {
        this.modelToProvider.delete(modelId)
      }
    }
  }

  getProvider(id: string): ModelProvider | null {
    return this.providers.get(id) || null
  }

  async listAllModels(): Promise<ModelInfo[]> {
    const allModels: ModelInfo[] = []

    for (const provider of this.providers.values()) {
      try {
        if (provider.isConfigured()) {
          const models = await provider.listModels()
          allModels.push(...models)
          models.forEach((m) => this.modelToProvider.set(m.id, provider.id))
        }
      } catch (error) {
        console.error(`Error fetching models from ${provider.id}:`, error)
      }
    }

    return allModels
  }

  setModelProviderMapping(modelId: string, providerId: string): void {
    this.modelToProvider.set(modelId, providerId)
  }

  removeModelProviderMapping(modelId: string): void {
    this.modelToProvider.delete(modelId)
  }

  cleanModelId(modelId: string): string {
    if (modelId.includes(':')) {
      const parts = modelId.split(':')
      const possibleProvider = parts[0]
      if (this.providers.has(possibleProvider)) {
        return parts.slice(1).join(':')
      }
    }
    return modelId
  }

  getProviderForModel(modelId: string): ModelProvider | null {
    let providerId: string | undefined
    let cleanId = modelId

    if (modelId.includes(':')) {
      const parts = modelId.split(':')
      const possibleProvider = parts[0]
      if (this.providers.has(possibleProvider)) {
        providerId = possibleProvider
        cleanId = parts.slice(1).join(':')
      }
    }

    if (!providerId) {
      providerId = this.modelToProvider.get(cleanId)
    }

    if (!providerId) {
      try {
        const customModel = customModelService.getCustomModel(cleanId)
        if (customModel) {
          providerId = customModel.host
          this.modelToProvider.set(cleanId, providerId!)
        }
      } catch (error) {
        console.error('Error fetching custom model fallback:', error)
      }
    }
    if (!providerId) {
      console.warn(`No provider found for model: ${cleanId}`)
      return null
    }
    return this.getProvider(providerId)
  }

  getProviderIdForModel(modelId: string): string | null {
    let providerId: string | undefined
    let cleanId = modelId

    if (modelId.includes(':')) {
      const parts = modelId.split(':')
      const possibleProvider = parts[0]
      if (this.providers.has(possibleProvider)) {
        providerId = possibleProvider
        cleanId = parts.slice(1).join(':')
      }
    }

    if (!providerId) {
      providerId = this.modelToProvider.get(cleanId)
    }

    if (!providerId) {
      try {
        const customModel = customModelService.getCustomModel(cleanId)
        if (customModel) {
          providerId = customModel.host
          this.modelToProvider.set(cleanId, providerId!)
        }
      } catch (error) {
        console.error('Error fetching custom model ID fallback:', error)
      }
    }
    return providerId || null
  }

  listProviders(): ModelProvider[] {
    return Array.from(this.providers.values())
  }

  private registerCustomProviders(): void {
    try {
      for (const provider of customProviderService.listCustomProviders()) {
        this.registerProvider(new OpenAICompatibleProvider(provider))
      }
    } catch (error) {
      console.error('[gateway] Error loading custom providers:', error)
    }
  }
}

export const providerGateway = new ProviderGateway()
