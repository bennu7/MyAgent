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
  setTheme: (theme: Theme) => Promise<void>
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

interface AutoRouteSlice {
  autoRouteEnabled: boolean
  autoRouteFastModel: string
  autoRouteStandardModel: string
  autoRoutePowerfulModel: string
  setAutoRouteEnabled: (enabled: boolean) => Promise<void>
  setAutoRouteFastModel: (model: string) => Promise<void>
  setAutoRouteStandardModel: (model: string) => Promise<void>
  setAutoRoutePowerfulModel: (model: string) => Promise<void>
}

interface VisionFallbackSlice {
  visionFallbackEnabled: boolean
  visionModel1: string
  visionModel2: string
  visionModel3: string
  visionTimeoutMs: number
  setVisionFallbackEnabled: (enabled: boolean) => Promise<void>
  setVisionModel1: (model: string) => Promise<void>
  setVisionModel2: (model: string) => Promise<void>
  setVisionModel3: (model: string) => Promise<void>
  setVisionTimeoutMs: (timeout: number) => Promise<void>
}

interface GeneralFallbackSlice {
  generalFallbackModel: string
  setGeneralFallbackModel: (model: string) => Promise<void>
}

interface MultiAgentSlice {
  multiAgentEnabled: boolean
  setMultiAgentEnabled: (enabled: boolean) => Promise<void>
}

interface NotificationsSlice {
  notificationsEnabled: boolean
  setNotificationsEnabled: (enabled: boolean) => Promise<void>
}

interface TransparentShellSlice {
  /** macOS vibrancy for sidebar and right workspace dock */
  transparentShell: boolean
  setTransparentShell: (enabled: boolean) => Promise<void>
}

interface QuotaSlice {
  disableQuotaLimits: boolean
  setDisableQuotaLimits: (enabled: boolean) => Promise<void>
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
  AutoRouteSlice &
  VisionFallbackSlice &
  GeneralFallbackSlice &
  MultiAgentSlice &
  NotificationsSlice &
  TransparentShellSlice &
  QuotaSlice &
  SettingsLoadingSlice

// ── Store implementation ────────────────────────────────────────────────────

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      // ── Theme ──────────────────────────────────────────────────────────
      theme: 'dark' as Theme,
      setTheme: async (theme) => {
        await window.api.settings.setSetting('theme', theme)
        set({ theme })
      },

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
        if (mcpId === 'context7') {
          await window.api.mcp.setEnabled('context7', enabled)
        } else {
          await window.api.settings.setSetting(`mcp-enabled-${mcpId}`, String(enabled))
        }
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

      // ── Auto-routing ───────────────────────────────────────────────────
      autoRouteEnabled: false,
      autoRouteFastModel: '',
      autoRouteStandardModel: '',
      autoRoutePowerfulModel: '',
      setAutoRouteEnabled: async (enabled) => {
        await window.api.settings.setSetting('auto-route-enabled', String(enabled))
        set({ autoRouteEnabled: enabled })
      },
      setAutoRouteFastModel: async (model) => {
        await window.api.settings.setSetting('auto-route-fast-model', model)
        set({ autoRouteFastModel: model })
      },
      setAutoRouteStandardModel: async (model) => {
        await window.api.settings.setSetting('auto-route-standard-model', model)
        set({ autoRouteStandardModel: model })
      },
      setAutoRoutePowerfulModel: async (model) => {
        await window.api.settings.setSetting('auto-route-powerful-model', model)
        set({ autoRoutePowerfulModel: model })
      },

      // ── Vision Fallback ────────────────────────────────────────────────
      visionFallbackEnabled: false,
      visionModel1: '',
      visionModel2: '',
      visionModel3: '',
      visionTimeoutMs: 30000,
      setVisionFallbackEnabled: async (enabled) => {
        await window.api.settings.setSetting('vision-fallback-enabled', String(enabled))
        set({ visionFallbackEnabled: enabled })
      },
      setVisionModel1: async (model) => {
        await window.api.settings.setSetting('vision-fallback-model-1', model)
        set({ visionModel1: model })
      },
      setVisionModel2: async (model) => {
        await window.api.settings.setSetting('vision-fallback-model-2', model)
        set({ visionModel2: model })
      },
      setVisionModel3: async (model) => {
        await window.api.settings.setSetting('vision-fallback-model-3', model)
        set({ visionModel3: model })
      },
      setVisionTimeoutMs: async (timeout) => {
        await window.api.settings.setSetting('vision-fallback-timeout-ms', String(timeout))
        set({ visionTimeoutMs: timeout })
      },

      // ── General Fallback ───────────────────────────────────────────────
      generalFallbackModel: '',
      setGeneralFallbackModel: async (model) => {
        await window.api.settings.setSetting('general-fallback-model', model)
        set({ generalFallbackModel: model })
      },

      // ── Multi-Agent ───────────────────────────────────────────────────
      multiAgentEnabled: false,
      setMultiAgentEnabled: async (enabled) => {
        await window.api.settings.setSetting('multi-agent-enabled', String(enabled))
        set({ multiAgentEnabled: enabled })
      },

      // ── Notifications ─────────────────────────────────────────────────
      notificationsEnabled: true,
      setNotificationsEnabled: async (enabled) => {
        await window.api.settings.setSetting('notifications-enabled', String(enabled))
        set({ notificationsEnabled: enabled })
      },

      // ── Transparent shell (macOS vibrancy) ────────────────────────────
      transparentShell: true,
      setTransparentShell: async (enabled) => {
        await window.api.settings.setSetting('transparent-shell', String(enabled))
        set({ transparentShell: enabled })
      },

      // ── Quota Limits ──────────────────────────────────────────────────
      disableQuotaLimits: false,
      setDisableQuotaLimits: async (enabled) => {
        await window.api.settings.setSetting('disable-quota-limits', String(enabled))
        set({ disableQuotaLimits: enabled })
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
                if (key === 'context7') {
                  try {
                    const result = await window.api.mcp.getServer('context7')
                    if (result.success && result.server) {
                      providers[key].enabled = (result.server as { enabled: boolean }).enabled
                    }
                  } catch {
                    // Keep default
                  }
                } else {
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
            }

            // Load custom providers from DB
            try {
              const result = await window.api.customProvider.list()
              if (result.success) {
                for (const cp of result.providers) {
                  const apiKey = await window.api.settings.getApiKey(`${cp.id}-api-key`)
                  providers[cp.id] = {
                    id: cp.id,
                    name: cp.name,
                    apiKey: apiKey || null,
                    kind: 'llm',
                    base_url: cp.base_url
                  }
                }
              }
            } catch (e) {
              console.error('Failed to load custom providers:', e)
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

            // Load auto-routing settings
            let autoRouteEnabled = false
            let autoRouteFastModel = ''
            let autoRouteStandardModel = ''
            let autoRoutePowerfulModel = ''
            try {
              const dbEnabled = await window.api.settings.getSetting('auto-route-enabled')
              const dbFast = await window.api.settings.getSetting('auto-route-fast-model')
              const dbStandard = await window.api.settings.getSetting('auto-route-standard-model')
              const dbPowerful = await window.api.settings.getSetting('auto-route-powerful-model')
              if (dbEnabled) autoRouteEnabled = dbEnabled === 'true'
              if (dbFast) autoRouteFastModel = dbFast
              if (dbStandard) autoRouteStandardModel = dbStandard
              if (dbPowerful) autoRoutePowerfulModel = dbPowerful
            } catch (e) {
              console.error('Failed to load auto-routing settings from SQLite:', e)
            }

            // Load vision fallback settings
            let visionFallbackEnabled = false
            let visionModel1 = ''
            let visionModel2 = ''
            let visionModel3 = ''
            let visionTimeoutMs = 30000
            try {
              const dbEnabled = await window.api.settings.getSetting('vision-fallback-enabled')
              const dbModel1 = await window.api.settings.getSetting('vision-fallback-model-1')
              const dbModel2 = await window.api.settings.getSetting('vision-fallback-model-2')
              const dbModel3 = await window.api.settings.getSetting('vision-fallback-model-3')
              const dbTimeout = await window.api.settings.getSetting('vision-fallback-timeout-ms')
              if (dbEnabled) visionFallbackEnabled = dbEnabled === 'true'
              if (dbModel1) visionModel1 = dbModel1
              if (dbModel2) visionModel2 = dbModel2
              if (dbModel3) visionModel3 = dbModel3
              if (dbTimeout) visionTimeoutMs = parseInt(dbTimeout, 10)
            } catch (e) {
              console.error('Failed to load vision fallback settings from SQLite:', e)
            }

            // Load general fallback settings
            let generalFallbackModel = ''
            try {
              const dbFallback = await window.api.settings.getSetting('general-fallback-model')
              if (dbFallback) generalFallbackModel = dbFallback
            } catch (e) {
              console.error('Failed to load general fallback settings from SQLite:', e)
            }

            // Load multi-agent settings
            let multiAgentEnabled = false
            try {
              const dbMultiAgent = await window.api.settings.getSetting('multi-agent-enabled')
              if (dbMultiAgent !== null) {
                multiAgentEnabled = dbMultiAgent === 'true'
              }
            } catch (e) {
              console.error('Failed to load multi-agent settings from SQLite:', e)
            }

            // Load notifications settings
            let notificationsEnabled = true
            try {
              const dbNotifications = await window.api.settings.getSetting('notifications-enabled')
              if (dbNotifications !== null) {
                notificationsEnabled = dbNotifications === 'true'
              }
            } catch (e) {
              console.error('Failed to load notifications settings from SQLite:', e)
            }

            // Load transparent shell settings
            let transparentShell = true
            try {
              const dbTransparentShell = await window.api.settings.getSetting('transparent-shell')
              const dbTransparentSidebar =
                await window.api.settings.getSetting('transparent-sidebar')
              const dbTransparentDock = await window.api.settings.getSetting('transparent-dock')

              if (dbTransparentShell !== null) {
                transparentShell = dbTransparentShell === 'true'
              } else if (dbTransparentSidebar !== null || dbTransparentDock !== null) {
                const sidebar =
                  dbTransparentSidebar === null ? true : dbTransparentSidebar === 'true'
                const dock = dbTransparentDock === null ? true : dbTransparentDock === 'true'
                transparentShell = sidebar && dock
              }
            } catch (e) {
              console.error('Failed to load transparent shell settings from SQLite:', e)
            }

            // Load quota limits settings
            let disableQuotaLimits = false
            try {
              const dbDisableQuota = await window.api.settings.getSetting('disable-quota-limits')
              if (dbDisableQuota !== null) {
                disableQuotaLimits = dbDisableQuota === 'true'
              }
            } catch (e) {
              console.error('Failed to load disable-quota-limits settings from SQLite:', e)
            }

            // Load theme settings from SQLite
            let theme = get().theme
            try {
              const dbTheme = await window.api.settings.getSetting('theme')
              if (
                dbTheme === 'light' ||
                dbTheme === 'dark' ||
                dbTheme === 'system' ||
                dbTheme === 'dim'
              ) {
                theme = dbTheme as Theme
              }
            } catch (e) {
              console.error('Failed to load theme from SQLite:', e)
            }

            set({
              providers,
              theme,
              terminalFontFamily: fontFamily,
              terminalFontSize: fontSize,
              autoRouteEnabled,
              autoRouteFastModel,
              autoRouteStandardModel,
              autoRoutePowerfulModel,
              visionFallbackEnabled,
              visionModel1,
              visionModel2,
              visionModel3,
              visionTimeoutMs,
              generalFallbackModel,
              multiAgentEnabled,
              notificationsEnabled,
              transparentShell,
              disableQuotaLimits,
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
        terminalFontSize: state.terminalFontSize,
        transparentShell: state.transparentShell,
        disableQuotaLimits: state.disableQuotaLimits
      })
    }
  )
)
