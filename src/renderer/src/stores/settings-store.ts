import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// ── Promise-based mutex to prevent duplicate concurrent loads ───
let _loadingSettingsPromise: Promise<void> | null = null
let _loadingModelsPromise: Promise<void> | null = null

interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  provider?: string
  providerName?: string
  contextWindow?: number
  maxOutput?: number
}

interface ProviderConfig {
  id: string
  name: string
  apiKey: string | null
  kind: 'llm' | 'search' | 'mcp'
  enabled?: boolean
  description?: string
}

import type { Theme } from '../lib/theme/theme-types'

interface SettingsState {
  /** Active UI theme (e.g., 'light', 'dark', 'dim') */
  theme: Theme
  /** Indicates whether settings and keys have finished loading from storage */
  isLoaded: boolean
  /** Active AI provider (e.g., 'gemini', 'openai', 'openrouter', 'agentrouter') */
  selectedProvider: string
  /** Active AI model identifier (e.g., 'gemini-2.5-flash') */
  selectedModel: string
  /** List of AI models resolved and available for the configured API keys */
  availableModels: GeminiModel[]
  /** Error message if loading models fails */
  modelsError: string | null
  /** Map of AI and search provider credentials and configurations */
  providers: Record<string, ProviderConfig>
  /** Record of congested/rate-limited models to skip or warn about */
  congestedModels: Record<string, { timestamp: number; message: string }>

  /** Temporarily flags a model as congested to avoid redundant rate limit errors */
  markModelAsCongested: (modelId: string, message: string) => void
  /** Clears the congestion flag for a model */
  clearModelCongestion: (modelId: string) => void

  /**
   * Loads global configuration settings, terminal fonts, and decrypts
   * API keys from Electron safeStorage.
   */
  loadSettings: () => Promise<void>

  /** Fetches available AI models from the provider gateway */
  loadModels: () => Promise<void>

  /** Updates the active UI theme */
  setTheme: (theme: Theme) => void
  /** Changes the selected active AI provider */
  setSelectedProvider: (provider: string) => void
  /** Changes the selected active AI model */
  setSelectedModel: (model: string) => void
  /** Overwrites the list of available models in store */
  setAvailableModels: (models: GeminiModel[]) => void
  /** Sets the model loading error message */
  setModelsError: (error: string | null) => void

  /** Decrypts and saves the API key for a provider to Electron safeStorage */
  setProviderApiKey: (provider: string, key: string) => Promise<void>
  /** Gets the API key for a provider from memory */
  getProviderApiKey: (provider: string) => string | null

  /** Font family for the terminal emulator pane */
  terminalFontFamily: string
  /** Font size in pixels for the terminal emulator pane */
  terminalFontSize: number

  /** Saves and sets the terminal font family */
  setTerminalFontFamily: (fontFamily: string) => Promise<void>
  /** Saves and sets the terminal font size */
  setTerminalFontSize: (fontSize: number) => Promise<void>

  /** Enables/disables an MCP tool provider (e.g., exa, context7) */
  toggleMcpEnabled: (mcpId: string, enabled: boolean) => Promise<void>
}

const DEFAULT_PROVIDERS: Record<string, ProviderConfig> = {
  gemini: { id: 'gemini', name: 'Google Gemini', apiKey: null, kind: 'llm' },
  openai: { id: 'openai', name: 'OpenAI', apiKey: null, kind: 'llm' },
  openrouter: { id: 'openrouter', name: 'OpenRouter', apiKey: null, kind: 'llm' },
  agentrouter: { id: 'agentrouter', name: 'AgentRouter', apiKey: null, kind: 'llm' },
  opencode: { id: 'opencode', name: 'OpenCode', apiKey: null, kind: 'llm' },
  exa: {
    id: 'exa',
    name: 'Exa Search',
    apiKey: null,
    kind: 'search',
    enabled: true,
    description: 'Web search & content retrieval'
  },
  context7: {
    id: 'context7',
    name: 'Context7 Docs',
    apiKey: null,
    kind: 'mcp',
    enabled: true,
    description: 'Official developer documentation search'
  }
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
      terminalFontFamily: "Menlo, Monaco, 'Courier New', monospace",
      terminalFontSize: 12,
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
        if (_loadingSettingsPromise) return _loadingSettingsPromise
        _loadingSettingsPromise = (async () => {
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

              if (providers[key].kind === 'search' || providers[key].kind === 'mcp') {
                try {
                  const dbEnabled = await window.api.settings.getSetting(`mcp-enabled-${key}`)
                  if (dbEnabled !== null) {
                    providers[key].enabled = dbEnabled === 'true'
                  }
                } catch {
                  // Keep default
                }
              }
            }

            // Load terminal font settings
            let fontFamily = "Menlo, Monaco, 'Courier New', monospace"
            let fontSize = 12
            try {
              const dbFont = await window.api.settings.getSetting('terminal-font-family')
              const dbSize = await window.api.settings.getSetting('terminal-font-size')
              if (dbFont) fontFamily = dbFont
              if (dbSize) fontSize = parseInt(dbSize, 10)
            } catch (e) {
              console.error('Failed to load terminal settings from SQLite:', e)
            }

            set({
              providers,
              terminalFontFamily: fontFamily,
              terminalFontSize: fontSize,
              isLoaded: true
            })

            // Load models if any provider has API key
            const hasAnyApiKey = Object.values(providers).some((p) => p.kind === 'llm' && p.apiKey)
            if (hasAnyApiKey) {
              await get().loadModels()
            }
          } catch {
            set({ isLoaded: true })
          } finally {
            _loadingSettingsPromise = null
          }
        })()
        return _loadingSettingsPromise
      },
      loadModels: async () => {
        if (_loadingModelsPromise) return _loadingModelsPromise
        _loadingModelsPromise = (async () => {
          set({ modelsError: null })
          try {
            const result = await window.api.models.list()
            if (result.success && result.models) {
              set({ availableModels: result.models })
            }
          } catch (err) {
            set({ modelsError: err instanceof Error ? err.message : 'Failed to load models' })
          } finally {
            _loadingModelsPromise = null
          }
        })()
        return _loadingModelsPromise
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
      },
      setTerminalFontFamily: async (fontFamily: string) => {
        await window.api.settings.setSetting('terminal-font-family', fontFamily)
        set({ terminalFontFamily: fontFamily })
      },
      setTerminalFontSize: async (fontSize: number) => {
        await window.api.settings.setSetting('terminal-font-size', String(fontSize))
        set({ terminalFontSize: fontSize })
      },
      toggleMcpEnabled: async (mcpId: string, enabled: boolean) => {
        await window.api.settings.setSetting(`mcp-enabled-${mcpId}`, String(enabled))
        set((state) => ({
          providers: {
            ...state.providers,
            [mcpId]: { ...state.providers[mcpId], enabled }
          }
        }))
      }
    }),
    {
      name: 'myagent-settings',
      partialize: (state) => ({
        selectedProvider: state.selectedProvider,
        selectedModel: state.selectedModel,
        theme: state.theme,
        congestedModels: state.congestedModels,
        terminalFontFamily: state.terminalFontFamily,
        terminalFontSize: state.terminalFontSize
      })
    }
  )
)
