import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  provider?: string
  providerName?: string
  contextWindow?: number
}

interface ProviderConfig {
  id: string
  name: string
  apiKey: string | null
}

import type { Theme } from '../lib/theme/theme-types'

interface SettingsState {
  theme: Theme
  isLoaded: boolean
  selectedProvider: string
  selectedModel: string
  availableModels: GeminiModel[]
  modelsError: string | null
  providers: Record<string, ProviderConfig>
  congestedModels: Record<string, { timestamp: number; message: string }>
  markModelAsCongested: (modelId: string, message: string) => void
  clearModelCongestion: (modelId: string) => void
  loadSettings: () => Promise<void>
  loadModels: () => Promise<void>
  setTheme: (theme: Theme) => void
  setSelectedProvider: (provider: string) => void
  setSelectedModel: (model: string) => void
  setAvailableModels: (models: GeminiModel[]) => void
  setModelsError: (error: string | null) => void
  setProviderApiKey: (provider: string, key: string) => Promise<void>
  getProviderApiKey: (provider: string) => string | null
}

const DEFAULT_PROVIDERS: Record<string, ProviderConfig> = {
  gemini: { id: 'gemini', name: 'Google Gemini', apiKey: null },
  openai: { id: 'openai', name: 'OpenAI', apiKey: null },
  openrouter: { id: 'openrouter', name: 'OpenRouter', apiKey: null },
  opencode: { id: 'opencode', name: 'OpenCode', apiKey: null }
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: 'dark' as Theme,
      isLoaded: false,
      selectedProvider: 'gemini',
      selectedModel: 'gemini-2.5-flash',
      availableModels: [],
      modelsError: null,
      providers: DEFAULT_PROVIDERS,
      congestedModels: {},
      markModelAsCongested: (modelId, message) => {
        set((state) => ({
          congestedModels: {
            ...state.congestedModels,
            [modelId]: { timestamp: Date.now(), message }
          }
        }))
      },
      clearModelCongestion: (modelId) => {
        set((state) => {
          const congestedModels = { ...state.congestedModels }
          delete congestedModels[modelId]
          return { congestedModels }
        })
      },
      loadSettings: async () => {
        try {
          // Load API keys for all providers
          const providers = { ...DEFAULT_PROVIDERS }
          for (const [key] of Object.entries(providers)) {
            try {
              const apiKey = await window.api.settings.getApiKey(`${key}-api-key`)
              providers[key].apiKey = apiKey || null
            } catch {
              providers[key].apiKey = null
            }
          }
          set({ providers, isLoaded: true })
          // Load models if any provider has API key
          const hasAnyApiKey = Object.values(providers).some((p) => p.apiKey)
          if (hasAnyApiKey) {
            await get().loadModels()
          }
        } catch {
          set({ isLoaded: true })
        }
      },
      loadModels: async () => {
        set({ modelsError: null })
        try {
          const result = await window.api.models.list()
          if (result.success && result.models) {
            set({ availableModels: result.models })
          }
        } catch (err) {
          set({ modelsError: err instanceof Error ? err.message : 'Failed to load models' })
        }
      },
      setTheme: (theme: Theme) => set({ theme }),
      setSelectedProvider: (provider) => set({ selectedProvider: provider }),
      setSelectedModel: (model) => set({ selectedModel: model }),
      setAvailableModels: (models) => set({ availableModels: models }),
      setModelsError: (error) => set({ modelsError: error }),
      setProviderApiKey: async (provider: string, key: string) => {
        await window.api.settings.setApiKey(key, `${provider}-api-key`)
        set((state) => ({
          providers: {
            ...state.providers,
            [provider]: { ...state.providers[provider], apiKey: key }
          }
        }))
        if (key) {
          await get().loadModels()
        }
      },
      getProviderApiKey: (provider: string) => {
        return get().providers[provider]?.apiKey || null
      }
    }),
    {
      name: 'myagent-settings',
      partialize: (state) => ({
        selectedProvider: state.selectedProvider,
        selectedModel: state.selectedModel,
        theme: state.theme,
        congestedModels: state.congestedModels
      })
    }
  )
)
