import { useState, useEffect, useRef } from 'react'
import { useSettings } from '../hooks/useStores'
import { useTheme } from '../hooks/useTheme'
import ThemeSettings from './settings/ThemeSettings'

interface Props {
  onClose: () => void
}

const PROVIDERS = [
  { id: 'opencode', name: 'OpenCode', icon: '💻' },
  { id: 'openrouter', name: 'OpenRouter', icon: '🌐' },
  { id: 'agentrouter', name: 'AgentRouter', icon: '🚀' },
  { id: 'custom', name: 'Custom Models', icon: '🔧' },
  { id: 'gemini', name: 'Google Gemini', icon: '🔵' },
  { id: 'openai', name: 'OpenAI', icon: '⚫' }
]

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { providers, setProviderApiKey } = useSettings()
  const { theme, setTheme } = useTheme()
  const [activeMenu, setActiveMenu] = useState<'appearance' | 'providers'>('appearance')
  const [activeTab, setActiveTab] = useState('opencode')
  const [newKey, setNewKey] = useState('')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [customModels, setCustomModels] = useState<
    Array<{ model_id: string; display_name: string; provider: string }>
  >([])
  const [newModelId, setNewModelId] = useState('')
  const [newModelName, setNewModelName] = useState('')
  const [newModelProvider, setNewModelProvider] = useState('opencode')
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

  const handleSave = async (): Promise<void> => {
    if (!newKey.trim()) {
      setError('API Key tidak boleh kosong')
      return
    }
    setError('')
    try {
      await setProviderApiKey(activeTab, newKey.trim())
      setNewKey('')
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch {
      setError('Gagal menyimpan API Key')
    }
  }

  const handleAddCustomModel = async (): Promise<void> => {
    if (!newModelId.trim() || !newModelName.trim()) {
      setError('Model ID dan nama tidak boleh kosong')
      return
    }
    setError('')
    try {
      await window.api.customModel.add(newModelId.trim(), newModelName.trim(), newModelProvider)
      setNewModelId('')
      setNewModelName('')
      setNewModelProvider('openrouter')
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      await loadCustomModels()
      // Notify ModelDropdown to refresh
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah model')
    }
  }

  const handleRemoveCustomModel = async (modelId: string): Promise<void> => {
    try {
      await window.api.customModel.remove(modelId)
      await loadCustomModels()
      // Notify ModelDropdown to refresh
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      console.error('Failed to remove custom model:', err)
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
              setError('')
            }}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left cursor-pointer ${
              activeMenu === 'appearance'
                ? 'bg-accent/15 text-accent border border-accent/20'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
            }`}
          >
            Tampilan
          </button>
          <button
            onClick={() => {
              setActiveMenu('providers')
              setError('')
            }}
            className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left cursor-pointer ${
              activeMenu === 'providers'
                ? 'bg-accent/15 text-accent border border-accent/20'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent'
            }`}
          >
            API Key Provider
          </button>
        </div>

        {/* Right Content Panel */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-background/25">
            <h2 className="text-sm font-semibold text-foreground">
              {activeMenu === 'appearance' ? 'Pengaturan Tampilan' : 'Pengaturan API Key Provider'}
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
            <div className="flex border-b border-border bg-background/50 overflow-x-auto shrink-0 scrollbar-none">
              {PROVIDERS.map((provider) => (
                <button
                  key={provider.id}
                  onClick={() => {
                    setActiveTab(provider.id)
                    setNewKey('')
                    setNewModelId('')
                    setNewModelName('')
                    setError('')
                  }}
                  className={`flex-1 min-w-[80px] px-3 py-3 text-[11px] font-medium transition-colors border-b-2 whitespace-nowrap cursor-pointer ${
                    activeTab === provider.id
                      ? 'border-accent text-accent'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="mr-1">{provider.icon}</span>
                  {provider.name}
                </button>
              ))}
            </div>
          )}

          {/* Main Content Area */}
          <div className="p-6 overflow-y-auto flex-1 space-y-5">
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
                          <option value="openrouter">OpenRouter</option>
                          <option value="agentrouter">AgentRouter</option>
                          <option value="openai">OpenAI</option>
                          <option value="gemini">Gemini</option>
                          <option value="opencode">OpenCode</option>
                        </select>
                      </div>

                      {error && <p className="text-xs text-destructive">{error}</p>}
                      {saved && <p className="text-xs text-accent">✓ Model ditambahkan</p>}

                      <button
                        onClick={handleAddCustomModel}
                        className="w-full px-4 py-2 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-sm cursor-pointer"
                      >
                        Tambah Model
                      </button>

                      {/* Custom Models List */}
                      {customModels.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-border">
                          <p className="text-[11px] font-medium text-muted-foreground">
                            Model yang ditambahkan:
                          </p>
                          <div className="grid grid-cols-1 gap-2 max-h-[200px] overflow-y-auto pr-1">
                            {customModels.map((model) => (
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
                                  Hapus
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
                      {/* API Key Section */}
                      <div className="p-3.5 rounded-xl bg-background border border-border flex items-center justify-between">
                        <div className="space-y-0.5">
                          <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wider">
                            Status
                          </span>
                          {isConfigured ? (
                            <p className="font-mono text-xs text-muted-foreground mt-0.5">
                              ••••••••••••{currentProvider?.apiKey?.slice(-4)}
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground mt-0.5">
                              Belum dikonfigurasi
                            </p>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                            isConfigured
                              ? 'bg-accent/10 text-accent border border-accent/20'
                              : 'bg-warning/10 text-warning border border-warning/20'
                          }`}
                        >
                          {isConfigured ? 'AKTIF' : 'BELUM AKTIF'}
                        </span>
                      </div>

                      <div className="space-y-2">
                        <label className="block text-[11px] font-medium text-muted-foreground">
                          {currentProvider?.name} API Key
                        </label>
                        <input
                          type="password"
                          value={newKey}
                          onChange={(e) => setNewKey(e.target.value)}
                          placeholder={`Masukkan API key ${currentProvider?.name} di sini...`}
                          className="w-full px-3 py-2 rounded-lg bg-background border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
                        />
                      </div>

                      {error && <p className="text-xs text-destructive">{error}</p>}
                      {saved && <p className="text-xs text-accent">✓ API Key tersimpan</p>}

                      <button
                        onClick={handleSave}
                        className="w-full px-4 py-2 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-sm cursor-pointer"
                      >
                        Simpan
                      </button>

                      {/* Special Input Manual List ID AI for OpenCode */}
                      {activeTab === 'opencode' && isConfigured && (
                        <div className="pt-4 border-t border-border space-y-3">
                          <h3 className="text-xs font-semibold text-foreground">
                            Kelola Model OpenCode Manual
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
                                Nama Tampilan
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
                                  setError('Model ID dan nama tidak boleh kosong')
                                  return
                                }
                                setError('')
                                try {
                                  await window.api.customModel.add(
                                    newModelId.trim(),
                                    newModelName.trim(),
                                    'opencode'
                                  )
                                  setNewModelId('')
                                  setNewModelName('')
                                  setSaved(true)
                                  setTimeout(() => setSaved(false), 2000)
                                  await loadCustomModels()
                                  window.dispatchEvent(new Event('custom-models-updated'))
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : 'Gagal menambah model'
                                  )
                                }
                              }}
                              className="w-full px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-xs cursor-pointer"
                            >
                              Tambah Model OpenCode
                            </button>
                          </div>

                          {/* Custom OpenCode Models List */}
                          {customModels.filter((m) => m.provider === 'opencode').length > 0 && (
                            <div className="space-y-2 mt-3">
                              <p className="text-[10px] font-semibold text-muted-foreground tracking-wider uppercase">
                                Model Kustom Terdaftar:
                              </p>
                              <div className="grid grid-cols-1 gap-2 max-h-[150px] overflow-y-auto pr-1">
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
                                        Hapus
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
        </div>
      </div>
    </div>
  )
}
