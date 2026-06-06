import { useState, useEffect, useRef } from 'react'
import { useSettings } from '../hooks/useStores'
import { useTheme } from '../hooks/useTheme'
import ThemeSettings from './settings/ThemeSettings'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Trash2, Eye, EyeOff, Zap, AlertCircle, Check } from 'lucide-react'

interface Props {
  onClose: () => void
}

const PROVIDERS = [
  { id: 'exa', name: 'Exa Search' },
  { id: 'opencode', name: 'OpenCode' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'agentrouter', name: 'AgentRouter' },
  { id: 'custom', name: 'Custom Models' },
  { id: 'gemini', name: 'Google Gemini' },
  { id: 'openai', name: 'OpenAI' }
]

interface TabState {
  newKey: string
  saved: boolean
  error: string
  showKey: boolean
  testing: boolean
  testSuccess: boolean | null
  testMessage: string
}

function createDefaultTabState(): TabState {
  return {
    newKey: '',
    saved: false,
    error: '',
    showKey: false,
    testing: false,
    testSuccess: null,
    testMessage: ''
  }
}

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { providers, setProviderApiKey } = useSettings()
  const { theme, setTheme } = useTheme()
  const [activeMenu, setActiveMenu] = useState<'appearance' | 'providers'>('appearance')
  const [activeTab, setActiveTab] = useState('opencode')

  // ── Per‑tab state ──────────────────────────────────────────────
  const [tabStates, setTabStates] = useState<Record<string, TabState>>({})

  const tabState = tabStates[activeTab] || createDefaultTabState()

  const updateTabState = (patch: Partial<TabState>): void => {
    setTabStates((prev) => ({
      ...prev,
      [activeTab]: { ...(prev[activeTab] || createDefaultTabState()), ...patch }
    }))
  }

  // ── Custom‑model state (still global — not provider‑scoped) ────
  const [customModels, setCustomModels] = useState<
    Array<{ model_id: string; display_name: string; provider: string }>
  >([])
  const [newModelId, setNewModelId] = useState('')
  const [newModelName, setNewModelName] = useState('')
  const [newModelProvider, setNewModelProvider] = useState('agentrouter')
  const overlayRef = useRef<HTMLDivElement>(null)

  // Load custom models on mount
  useEffect(() => {
    loadCustomModels()
  }, [])

  const loadCustomModels = async (): Promise<void> => {
    try {
      const result = await window.api.customModel.list()
      if (result.success) {
        setCustomModels(
          result.models as Array<{ model_id: string; display_name: string; provider: string }>
        )
      }
    } catch (err) {
      console.error('Failed to load custom models:', err)
    }
  }

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const currentProvider = activeTab === 'custom' ? null : providers[activeTab]
  const isConfigured = activeTab === 'custom' ? true : !!currentProvider?.apiKey

  // ── Handlers (per‑tab) ─────────────────────────────────────────
  const handleSave = async (): Promise<void> => {
    if (!tabState.newKey.trim()) {
      updateTabState({ error: 'API Key cannot be empty' })
      return
    }
    updateTabState({ error: '' })
    try {
      await setProviderApiKey(activeTab, tabState.newKey.trim())
      updateTabState({ newKey: '', saved: true, testSuccess: null, testMessage: '' })
      setTimeout(() => updateTabState({ saved: false }), 2000)
    } catch {
      updateTabState({ error: 'Failed to save API Key' })
    }
  }

  const handleTestKey = async (): Promise<void> => {
    const keyToTest = tabState.newKey.trim() || currentProvider?.apiKey
    if (!keyToTest) {
      updateTabState({ testSuccess: false, testMessage: 'API Key is required to test.' })
      return
    }
    updateTabState({ testing: true, testSuccess: null, testMessage: 'Testing connection...' })
    try {
      const result = await window.api.settings.testApiKey(activeTab, keyToTest)
      if (result.success) {
        updateTabState({
          testing: false,
          testSuccess: true,
          testMessage: result.message
        })
      } else {
        updateTabState({
          testing: false,
          testSuccess: false,
          testMessage: result.message
        })
      }
    } catch (err: any) {
      updateTabState({
        testing: false,
        testSuccess: false,
        testMessage: err?.message || 'Connection failed. Please check your API key.'
      })
    }
  }

  const handleDeleteKey = async (): Promise<void> => {
    try {
      await setProviderApiKey(activeTab, '')
      updateTabState({
        newKey: '',
        testSuccess: null,
        testMessage: '',
        error: ''
      })
    } catch {
      updateTabState({ error: 'Failed to delete API Key' })
    }
  }

  const handleAddCustomModel = async (): Promise<void> => {
    if (!newModelId.trim() || !newModelName.trim()) {
      updateTabState({ error: 'Model ID and display name cannot be empty' })
      return
    }
    updateTabState({ error: '' })
    try {
      await window.api.customModel.add(newModelId.trim(), newModelName.trim(), newModelProvider)
      setNewModelId('')
      setNewModelName('')
      setNewModelProvider('agentrouter')
      updateTabState({ saved: true })
      setTimeout(() => updateTabState({ saved: false }), 2000)
      await loadCustomModels()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      updateTabState({ error: err instanceof Error ? err.message : 'Failed to add model' })
    }
  }

  const handleRemoveCustomModel = async (modelId: string): Promise<void> => {
    try {
      await window.api.customModel.remove(modelId)
      await loadCustomModels()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      console.error('Failed to remove custom model:', err)
    }
  }

  // ── Tab‑indicator helper ───────────────────────────────────────
  const getTabConnectionState = (
    providerId: string
  ): 'connected' | 'error' | 'testing' | 'none' => {
    if (providerId === 'custom') return 'none'
    const ts = tabStates[providerId]
    if (ts?.testing) return 'testing'
    if (ts?.testSuccess === true) return 'connected'
    if (ts?.testSuccess === false) return 'error'
    if (providers[providerId]?.apiKey && !ts) return 'connected' // saved earlier, no test result
    if (providers[providerId]?.apiKey) return 'connected'
    return 'none'
  }

  const getTabDotClass = (providerId: string): string => {
    const state = getTabConnectionState(providerId)
    switch (state) {
      case 'connected':
        return 'bg-green-500'
      case 'error':
        return 'bg-red-500'
      case 'testing':
        return 'bg-yellow-500 animate-pulse'
      default:
        return 'bg-muted-foreground/30'
    }
  }

  return (
    <div
      ref={overlayRef}
      onClick={(e) => e.target === overlayRef.current && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl h-[720px] mx-4 rounded-2xl bg-panel border border-border shadow-2xl overflow-hidden flex animate-in fade-in zoom-in-95 duration-200">
        {/* Left Sidebar Menu */}
        <div className="w-48 bg-muted/30 border-r border-border p-4 flex flex-col gap-1 shrink-0">
          <div className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase px-2 mb-3">
            Menu
          </div>
          <button
            onClick={() => {
              setActiveMenu('appearance')
              updateTabState({ error: '' })
            }}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left cursor-pointer ${
              activeMenu === 'appearance'
                ? 'bg-accent/15 text-accent border border-accent/20'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
            }`}
          >
            Appearance
          </button>
          <button
            onClick={() => {
              setActiveMenu('providers')
              updateTabState({ error: '' })
            }}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left cursor-pointer ${
              activeMenu === 'providers'
                ? 'bg-accent/15 text-accent border border-accent/20'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
            }`}
          >
            API Providers
          </button>
        </div>

        {/* Right Content Panel */}
        <div className="flex-1 flex flex-col min-w-0">
          <Tabs
            value={activeTab}
            onValueChange={(value) => {
              setActiveTab(value)
              setNewModelId('')
              setNewModelName('')
            }}
            className="flex-1 flex flex-col min-w-0 min-h-0"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-background/25 shrink-0">
              <h2 className="text-sm font-semibold text-foreground">
                {activeMenu === 'appearance' ? 'Appearance Settings' : 'API Provider Settings'}
              </h2>
              <button
                onClick={onClose}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors text-xs cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Tab Navigation for Providers (Only shown when activeMenu === 'providers') */}
            {activeMenu === 'providers' && (
              <TabsList className="flex border-b border-border bg-background/50 overflow-x-auto shrink-0 scrollbar-none w-full justify-start rounded-none h-auto p-0 bg-transparent">
                {PROVIDERS.map((provider) => (
                  <TabsTrigger
                    key={provider.id}
                    value={provider.id}
                    className="flex-1 min-w-[80px] px-3 py-3 text-[11px] font-medium transition-colors border-b-2 whitespace-nowrap rounded-none border-transparent data-[state=active]:border-accent data-[state=active]:text-accent data-[state=active]:bg-transparent hover:text-foreground text-muted-foreground bg-transparent shadow-none"
                  >
                    <span
                      className={getTabDotClass(provider.id)}
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: '50%',
                        display: 'inline-block',
                        marginRight: 4,
                        flexShrink: 0
                      }}
                    />
                    <span>{provider.name}</span>
                  </TabsTrigger>
                ))}
              </TabsList>
            )}

            {/* Main Content Area */}
            <div
              key={activeTab}
              className="p-6 overflow-y-auto flex-1 space-y-5 animate-in fade-in slide-in-from-right-2 duration-150"
            >
              {activeMenu === 'appearance' ? (
                <ThemeSettings currentTheme={theme} onThemeChange={setTheme} />
              ) : (
                <>
                  {activeTab === 'custom' ? (
                    <>
                      {/* Custom Models Section */}
                      <div className="space-y-4">
                        <div>
                          <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                            Model ID
                          </label>
                          <input
                            type="text"
                            value={newModelId}
                            onChange={(e) => setNewModelId(e.target.value)}
                            placeholder="e.g., deepseek/deepseek-v4-flash:free"
                            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                            Display Name
                          </label>
                          <input
                            type="text"
                            value={newModelName}
                            onChange={(e) => setNewModelName(e.target.value)}
                            placeholder="e.g., DeepSeek V4 Flash"
                            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                            Provider
                          </label>
                          <select
                            value={newModelProvider}
                            onChange={(e) => setNewModelProvider(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                          >
                            <option value="agentrouter">AgentRouter</option>
                            <option value="openai">OpenAI</option>
                            <option value="gemini">Gemini</option>
                          </select>
                        </div>

                        {tabState.error && (
                          <p className="text-xs text-destructive flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5" /> {tabState.error}
                          </p>
                        )}
                        {tabState.saved && (
                          <p className="text-xs text-green-500 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" /> Model added
                          </p>
                        )}

                        <button
                          onClick={handleAddCustomModel}
                          className="w-full px-4 py-2 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-sm cursor-pointer"
                        >
                          Add Model
                        </button>

                        {/* Custom Models List */}
                        {customModels.filter(
                          (m) => m.provider !== 'opencode' && m.provider !== 'openrouter'
                        ).length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-border">
                            <p className="text-[11px] font-medium text-muted-foreground">
                              Added Models:
                            </p>
                            <div className="grid grid-cols-1 gap-2">
                              {customModels
                                .filter(
                                  (m) => m.provider !== 'opencode' && m.provider !== 'openrouter'
                                )
                                .map((model) => (
                                  <div
                                    key={model.model_id}
                                    className="flex items-center justify-between p-2.5 rounded-lg bg-background border border-border"
                                  >
                                    <div className="flex-1 min-w-0">
                                      <p className="text-xs font-medium text-foreground truncate">
                                        {model.display_name}
                                      </p>
                                      <p className="text-[10px] text-muted-foreground truncate">
                                        {model.model_id}
                                      </p>
                                      <p className="text-[9px] text-accent/80 uppercase font-semibold mt-0.5">
                                        {model.provider}
                                      </p>
                                    </div>
                                    <button
                                      onClick={() => handleRemoveCustomModel(model.model_id)}
                                      className="ml-2 px-2 py-1 rounded text-[10px] bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="space-y-4">
                        {/* Connection Status Card */}
                        <div className="p-4 rounded-xl bg-background border border-border flex items-center justify-between">
                          <div className="space-y-1">
                            <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wider">
                              Connection Status
                            </span>
                            {tabState.testSuccess === true ? (
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-green-500" />
                                <p className="text-xs font-medium text-foreground">
                                  Connected (verified)
                                </p>
                              </div>
                            ) : tabState.testSuccess === false ? (
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-red-500" />
                                <p className="text-xs font-medium text-destructive">
                                  Connection failed
                                </p>
                              </div>
                            ) : isConfigured ? (
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-green-500" />
                                <p className="text-xs font-medium text-foreground">Connected</p>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span className="w-2 h-2 rounded-full bg-muted-foreground" />
                                <p className="text-xs text-muted-foreground">Not configured</p>
                              </div>
                            )}
                          </div>
                          <div>
                            {isConfigured && (
                              <button
                                onClick={handleDeleteKey}
                                className="px-3 py-1.5 rounded-lg bg-destructive/10 text-destructive hover:bg-destructive/20 text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Delete Key
                              </button>
                            )}
                          </div>
                        </div>

                        {/* API Key Input */}
                        <div className="space-y-2">
                          <label className="block text-[11px] font-medium text-muted-foreground">
                            {currentProvider?.name} API Key
                          </label>
                          <div className="relative">
                            <input
                              type={tabState.showKey ? 'text' : 'password'}
                              value={tabState.newKey}
                              onChange={(e) => updateTabState({ newKey: e.target.value })}
                              placeholder={`Enter ${currentProvider?.name} API key...`}
                              className="w-full px-3 py-2 pr-10 rounded-lg bg-background border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => updateTabState({ showKey: !tabState.showKey })}
                              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
                              title={tabState.showKey ? 'Hide' : 'Show'}
                            >
                              {tabState.showKey ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex gap-2">
                          <button
                            onClick={handleTestKey}
                            disabled={
                              tabState.testing || (!tabState.newKey.trim() && !isConfigured)
                            }
                            className="flex-1 px-4 py-2 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-medium transition-colors text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                          >
                            {tabState.testing ? (
                              <span className="w-3.5 h-3.5 rounded-full border-2 border-foreground border-t-transparent animate-spin" />
                            ) : (
                              <Zap className="w-3.5 h-3.5" />
                            )}
                            Test
                          </button>
                          <button
                            onClick={handleSave}
                            disabled={!tabState.newKey.trim()}
                            className="flex-1 px-4 py-2 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Save Key
                          </button>
                        </div>

                        {/* Status Messages */}
                        {tabState.error && (
                          <p className="text-xs text-destructive flex items-center gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5" /> {tabState.error}
                          </p>
                        )}
                        {tabState.saved && (
                          <p className="text-xs text-green-500 flex items-center gap-1.5">
                            <Check className="w-3.5 h-3.5" /> API Key saved successfully
                          </p>
                        )}
                        {tabState.testSuccess !== null && (
                          <p
                            className={`text-xs flex items-center gap-1.5 ${tabState.testSuccess ? 'text-green-500' : 'text-destructive'}`}
                          >
                            {tabState.testSuccess ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5" />
                            )}
                            {tabState.testMessage}
                          </p>
                        )}

                        {activeTab === 'exa' && (
                          <div className="rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground space-y-1">
                            <p className="text-foreground font-medium">
                              Primary backend for web research
                            </p>
                            <p>
                              `webResearch` will use Exa search and extracted page content first,
                              then fall back to public search when no Exa key is configured or Exa
                              fails.
                            </p>
                          </div>
                        )}

                        {/* Special Input Manual List ID AI for OpenCode */}
                        {activeTab === 'opencode' && isConfigured && (
                          <div className="pt-4 border-t border-border space-y-3">
                            <h3 className="text-xs font-semibold text-foreground">
                              Manage Manual OpenCode Models
                            </h3>
                            <div className="space-y-3 p-3.5 rounded-xl bg-background border border-border">
                              <div>
                                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                                  Model ID
                                </label>
                                <input
                                  type="text"
                                  value={newModelId}
                                  onChange={(e) => setNewModelId(e.target.value)}
                                  placeholder="e.g., opencode/deepseek-r1-custom"
                                  className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                                  Display Name
                                </label>
                                <input
                                  type="text"
                                  value={newModelName}
                                  onChange={(e) => setNewModelName(e.target.value)}
                                  placeholder="e.g., DeepSeek R1 Custom"
                                  className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                                />
                              </div>
                              <button
                                onClick={async () => {
                                  if (!newModelId.trim() || !newModelName.trim()) {
                                    updateTabState({
                                      error: 'Model ID and display name cannot be empty'
                                    })
                                    return
                                  }
                                  updateTabState({ error: '' })
                                  try {
                                    await window.api.customModel.add(
                                      newModelId.trim(),
                                      newModelName.trim(),
                                      'opencode'
                                    )
                                    setNewModelId('')
                                    setNewModelName('')
                                    updateTabState({ saved: true })
                                    setTimeout(() => updateTabState({ saved: false }), 2000)
                                    await loadCustomModels()
                                    window.dispatchEvent(new Event('custom-models-updated'))
                                  } catch (err) {
                                    updateTabState({
                                      error:
                                        err instanceof Error ? err.message : 'Failed to add model'
                                    })
                                  }
                                }}
                                className="w-full px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-xs cursor-pointer"
                              >
                                Add OpenCode Model
                              </button>
                            </div>

                            {/* Custom OpenCode Models List */}
                            {customModels.filter((m) => m.provider === 'opencode').length > 0 && (
                              <div className="space-y-2 mt-3">
                                <p className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase">
                                  Registered Custom Models:
                                </p>
                                <div className="grid grid-cols-1 gap-2">
                                  {customModels
                                    .filter((m) => m.provider === 'opencode')
                                    .map((model) => (
                                      <div
                                        key={model.model_id}
                                        className="flex items-center justify-between p-2.5 rounded-lg bg-background border border-border"
                                      >
                                        <div className="flex-1 min-w-0">
                                          <p className="text-xs font-medium text-foreground truncate">
                                            {model.display_name}
                                          </p>
                                          <p className="text-[10px] text-muted-foreground truncate">
                                            {model.model_id}
                                          </p>
                                        </div>
                                        <button
                                          onClick={() => handleRemoveCustomModel(model.model_id)}
                                          className="ml-2 px-2 py-1 rounded text-[10px] bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Special Input Manual List ID AI for OpenRouter */}
                        {activeTab === 'openrouter' && isConfigured && (
                          <div className="pt-4 border-t border-border space-y-3">
                            <h3 className="text-xs font-semibold text-foreground">
                              Manage Manual OpenRouter Models
                            </h3>
                            <div className="space-y-3 p-3.5 rounded-xl bg-background border border-border">
                              <div>
                                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                                  Model ID
                                </label>
                                <input
                                  type="text"
                                  value={newModelId}
                                  onChange={(e) => setNewModelId(e.target.value)}
                                  placeholder="e.g., deepseek/deepseek-v4-flash:free"
                                  className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                                  Display Name
                                </label>
                                <input
                                  type="text"
                                  value={newModelName}
                                  onChange={(e) => setNewModelName(e.target.value)}
                                  placeholder="e.g., DeepSeek V4 Flash"
                                  className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                                />
                              </div>
                              <button
                                onClick={async () => {
                                  if (!newModelId.trim() || !newModelName.trim()) {
                                    updateTabState({
                                      error: 'Model ID and display name cannot be empty'
                                    })
                                    return
                                  }
                                  updateTabState({ error: '' })
                                  try {
                                    await window.api.customModel.add(
                                      newModelId.trim(),
                                      newModelName.trim(),
                                      'openrouter'
                                    )
                                    setNewModelId('')
                                    setNewModelName('')
                                    updateTabState({ saved: true })
                                    setTimeout(() => updateTabState({ saved: false }), 2000)
                                    await loadCustomModels()
                                    window.dispatchEvent(new Event('custom-models-updated'))
                                  } catch (err) {
                                    updateTabState({
                                      error:
                                        err instanceof Error ? err.message : 'Failed to add model'
                                    })
                                  }
                                }}
                                className="w-full px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-xs cursor-pointer"
                              >
                                Add OpenRouter Model
                              </button>
                            </div>

                            {/* Custom OpenRouter Models List */}
                            {customModels.filter((m) => m.provider === 'openrouter').length > 0 && (
                              <div className="space-y-2 mt-3">
                                <p className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase">
                                  Registered Custom Models:
                                </p>
                                <div className="grid grid-cols-1 gap-2">
                                  {customModels
                                    .filter((m) => m.provider === 'openrouter')
                                    .map((model) => (
                                      <div
                                        key={model.model_id}
                                        className="flex items-center justify-between p-2.5 rounded-lg bg-background border border-border"
                                      >
                                        <div className="flex-1 min-w-0">
                                          <p className="text-xs font-medium text-foreground truncate">
                                            {model.display_name}
                                          </p>
                                          <p className="text-[10px] text-muted-foreground truncate">
                                            {model.model_id}
                                          </p>
                                        </div>
                                        <button
                                          onClick={() => handleRemoveCustomModel(model.model_id)}
                                          className="ml-2 px-2 py-1 rounded text-[10px] bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                                        >
                                          Delete
                                        </button>
                                      </div>
                                    ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </Tabs>
        </div>
      </div>
    </div>
  )
}
