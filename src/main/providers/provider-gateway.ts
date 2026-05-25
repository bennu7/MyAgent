import type { ModelProvider, ModelInfo } from './types'
import { GeminiProvider } from './gemini-provider'
import { OpenAIProvider } from './openai-provider'
import { OpenRouterProvider } from './openrouter-provider'
import { customModelService } from '../services/custom-model-service'

class ProviderGateway {
  private providers: Map<string, ModelProvider> = new Map()
  private modelToProvider: Map<string, string> = new Map()

  constructor() {
    try {
      this.registerProvider(new GeminiProvider())
      console.log('✓ GeminiProvider registered')
    } catch (error) {
      console.error('Failed to register GeminiProvider:', error)
    }

    try {
      this.registerProvider(new OpenAIProvider())
      console.log('✓ OpenAIProvider registered')
    } catch (error) {
      console.error('Failed to register OpenAIProvider:', error)
    }

    try {
      this.registerProvider(new OpenRouterProvider())
      console.log('✓ OpenRouterProvider registered')
    } catch (error) {
      console.error('Failed to register OpenRouterProvider:', error)
    }
  }

  async init(): Promise<void> {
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
      customModels.forEach((m) => this.modelToProvider.set(m.model_id, m.provider))
      console.log(`✓ Loaded ${customModels.length} custom models`)
    } catch (error) {
      console.error('Error loading custom models:', error)
    }
  }

  registerProvider(provider: ModelProvider): void {
    this.providers.set(provider.id, provider)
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

  getProviderForModel(modelId: string): ModelProvider | null {
    const providerId = this.modelToProvider.get(modelId)
    if (!providerId) {
      console.warn(`No provider found for model: ${modelId}`)
      return null
    }
    return this.getProvider(providerId)
  }

  getProviderIdForModel(modelId: string): string | null {
    return this.modelToProvider.get(modelId) || null
  }

  listProviders(): ModelProvider[] {
    return Array.from(this.providers.values())
  }
}

export const providerGateway = new ProviderGateway()
