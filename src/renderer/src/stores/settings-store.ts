import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { ProviderModel, ProviderConfig } from '../types/provider'
import type { Theme } from '../lib/theme/theme-types'

// Re-export for backward compatibility — consumers may import from this module.
export type { ProviderModel, ProviderConfig }

// ── Promise-based mutex to prevent duplicate concurrent loads ────────────────
let _loadingSettingsPromise: Promise<void> | null = null
let _loadingModelsPromise: Promise<void> | null = null

// ── Default provider configuration ──────────────────────────────────────────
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

// ── Store interface ─────────────────────────────────────────────────────────

interface ThemeSlice {
  /** Active UI theme (e.g., 'light', 'dark', 'dim') */
  theme: Theme
  setTheme: (theme: Theme) => void
}

interface ProviderSlice {
  /** Active AI provider (e.g., 'gemini', 'openai', 'openrouter', 'agentrouter') */
  selectedProvider: string
  /** Map of AI and search provider credentials and configurations */
  providers: Record<string, ProviderConfig>
  setSelectedProvider: (provider: string) => void
  /** Decrypts and saves the API key for a provider to Electron safeStorage */
  setProviderApiKey: (provider: string, key: string) => Promise<void>
  /** Gets the API key for a provider from memory */
  getProviderApiKey: (provider: string) => string | null
  /** Enables/disables an MCP tool provider (e.g., exa, context7) */
  toggleMcpEnabled: (mcpId: string, enabled: boolean) => Promise<void>
}

interface ModelSlice {
  /** Active AI model identifier (e.g., 'gemini-2.5-flash') */
  selectedModel: string
  /** List of AI models resolved and available for the configured API keys */
  availableModels: ProviderModel[]
  /** Error message if loading models fails */
  modelsError: string | null
  setSelectedModel: (model: string) => void
  setAvailableModels: (models: ProviderModel[]) => void
  setModelsError: (error: string | null) => void
  /** Fetches available AI models from the provider gateway */
  loadModels: () => Promise<void>
}

interface CongestionSlice {
  /** Record of congested/rate-limited models to skip or warn about */
  congestedModels: Record<string, { timestamp: number; message: string }>
  /** Temporarily flags a model as congested to avoid redundant rate limit errors */
  markModelAsCongested: (modelId: string, message: string) => void
  /** Clears the congestion flag for a model */
  clearModelCongestion: (modelId: string) => void
}

interface TerminalFontSlice {
  /** Font family for the terminal emulator pane */
  terminalFontFamily: string
  /** Font size in pixels for the terminal emulator pane */
  terminalFontSize: number
  setTerminalFontFamily: (fontFamily: string) => Promise<void>
  setTerminalFontSize: (fontSize: number) => Promise<void>
}

interface SettingsLoadingSlice {
  /** Indicates whether settings and keys have finished loading from storage */
  isLoaded: boolean
  /**
   * Loads global configuration settings, terminal fonts, and decrypts
   * API keys from Electron safeStorage.
   */
  loadSettings: () => Promise<void>
}

type SettingsState = ThemeSlice &
  ProviderSlice &
  ModelSlice &
  CongestionSlice &
  TerminalFontSlice &
  SettingsLoadingSlice

// ── Store implementation ────────────────────────────────────────────────────

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      // ── Theme ──────────────────────────────────────────────────────────
      theme: 'dark' as Theme,
      setTheme: (theme) => set({ theme }),

      // ── Providers ──────────────────────────────────────────────────────
      selectedProvider: 'gemini',
      providers: DEFAULT_PROVIDERS,
      setSelectedProvider: (provider) => set({ selectedProvider: provider }),
      setProviderApiKey: async (provider, key) => {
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
      getProviderApiKey: (provider) => {
        return get().providers[provider]?.apiKey || null
      },
      toggleMcpEnabled: async (mcpId, enabled) => {
        await window.api.settings.setSetting(`mcp-enabled-${mcpId}`, String(enabled))
        set((state) => ({
          providers: {
            ...state.providers,
            [mcpId]: { ...state.providers[mcpId], enabled }
          }
        }))
      },

      // ── Models ─────────────────────────────────────────────────────────
      selectedModel: 'gemini-2.5-flash',
      availableModels: [],
      modelsError: null,
      setSelectedModel: (model) => set({ selectedModel: model }),
      setAvailableModels: (models) => set({ availableModels: models }),
      setModelsError: (error) => set({ modelsError: error }),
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

      // ── Congestion tracking ────────────────────────────────────────────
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

      // ── Terminal fonts ─────────────────────────────────────────────────
      terminalFontFamily: "Menlo, Monaco, 'Courier New', monospace",
      terminalFontSize: 12,
      setTerminalFontFamily: async (fontFamily) => {
        await window.api.settings.setSetting('terminal-font-family', fontFamily)
        set({ terminalFontFamily: fontFamily })
      },
      setTerminalFontSize: async (fontSize) => {
        await window.api.settings.setSetting('terminal-font-size', String(fontSize))
        set({ terminalFontSize: fontSize })
      },

      // ── Settings loading ───────────────────────────────────────────────
      isLoaded: false,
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
