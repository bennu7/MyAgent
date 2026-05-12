import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
}

interface SettingsState {
  apiKey: string | null | undefined
  theme: 'dark' | 'light'
  isLoaded: boolean
  selectedModel: string
  availableModels: GeminiModel[]
  modelsError: string | null
  loadSettings: () => Promise<void>
  setApiKey: (key: string) => Promise<void>
  setTheme: (theme: 'dark' | 'light') => void
  setSelectedModel: (model: string) => void
  setAvailableModels: (models: GeminiModel[]) => void
  setModelsError: (error: string | null) => void
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      apiKey: undefined,
      theme: 'dark',
      isLoaded: false,
      selectedModel: 'gemini-3.0-flash-preview',
      availableModels: [],
      modelsError: null,
      loadSettings: async () => {
        try {
          const key = await window.api.settings.getApiKey()
          set({ apiKey: key || '', isLoaded: true })
        } catch {
          set({ apiKey: '', isLoaded: true })
        }
      },
      setApiKey: async (key: string) => {
        await window.api.settings.setApiKey(key)
        set({ apiKey: key })
      },
      setTheme: (theme) => set({ theme }),
      setSelectedModel: (model) => set({ selectedModel: model }),
      setAvailableModels: (models) => set({ availableModels: models }),
      setModelsError: (error) => set({ modelsError: error })
    }),
    {
      name: 'myagent-settings',
      partialize: (state) => ({
        selectedModel: state.selectedModel
      })
    }
  )
)
