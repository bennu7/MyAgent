import { useState, useEffect, useRef } from 'react'
import { useSettings } from '../hooks/useStores'

interface Props {
  onClose: () => void
}

const PROVIDERS = [
  { id: 'opencode', name: 'OpenCode', icon: '💻' },
  { id: 'openrouter', name: 'OpenRouter', icon: '🌐' },
  { id: 'custom', name: 'Custom Models', icon: '🔧' },
  { id: 'gemini', name: 'Google Gemini', icon: '🔵' },
  { id: 'openai', name: 'OpenAI', icon: '⚫' }
]

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { providers, setProviderApiKey } = useSettings()
  const [activeTab, setActiveTab] = useState('gemini')
  const [newKey, setNewKey] = useState('')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [customModels, setCustomModels] = useState<
    Array<{ model_id: string; display_name: string; provider: string }>
  >([])
  const [newModelId, setNewModelId] = useState('')
  const [newModelName, setNewModelName] = useState('')
  const [newModelProvider, setNewModelProvider] = useState('openrouter')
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
    >
      <div className="w-full max-w-md mx-4 rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800">
          <h2 className="text-lg font-semibold text-zinc-100">Pengaturan</h2>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Provider Tabs */}
        <div className="flex border-b border-zinc-800 bg-zinc-950/50 overflow-x-auto">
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
              className={`flex-1 px-3 py-3 text-xs font-medium transition-colors border-b-2 whitespace-nowrap ${
                activeTab === provider.id
                  ? 'border-emerald-500 text-emerald-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-300'
              }`}
            >
              <span className="mr-1">{provider.icon}</span>
              {provider.name}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-6 space-y-5 max-h-[60vh] overflow-y-auto">
          {activeTab === 'custom' ? (
            <>
              {/* Custom Models Section */}
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-2">Model ID</label>
                <input
                  type="text"
                  value={newModelId}
                  onChange={(e) => setNewModelId(e.target.value)}
                  placeholder="e.g., deepseek/deepseek-v4-flash:free"
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors text-xs"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-2">Display Name</label>
                <input
                  type="text"
                  value={newModelName}
                  onChange={(e) => setNewModelName(e.target.value)}
                  placeholder="e.g., DeepSeek V4 Flash"
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors text-xs"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-2">Provider</label>
                <select
                  value={newModelProvider}
                  onChange={(e) => setNewModelProvider(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100 focus:outline-none focus:border-emerald-500 transition-colors text-xs"
                >
                  <option value="openrouter">OpenRouter</option>
                  <option value="openai">OpenAI</option>
                  <option value="gemini">Gemini</option>
                  <option value="opencode">OpenCode</option>
                </select>
              </div>

              {error && <p className="text-xs text-red-400">{error}</p>}
              {saved && <p className="text-xs text-emerald-400">✓ Model ditambahkan</p>}

              <button
                onClick={handleAddCustomModel}
                className="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors text-sm"
              >
                Tambah Model
              </button>

              {/* Custom Models List */}
              {customModels.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-zinc-400">Model yang ditambahkan:</p>
                  {customModels.map((model) => (
                    <div
                      key={model.model_id}
                      className="flex items-center justify-between p-2 rounded-lg bg-zinc-950 border border-zinc-800"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-zinc-200 truncate">
                          {model.display_name}
                        </p>
                        <p className="text-xs text-zinc-500 truncate">{model.model_id}</p>
                        <p className="text-xs text-zinc-650 truncate">{model.provider}</p>
                      </div>
                      <button
                        onClick={() => handleRemoveCustomModel(model.model_id)}
                        className="ml-2 px-2 py-1 rounded text-xs bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              {/* API Key Section */}
              <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-zinc-500">Status</span>
                  <span
                    className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                      isConfigured
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                    }`}
                  >
                    {isConfigured ? 'Aktif' : 'Belum dikonfigurasi'}
                  </span>
                </div>
                {isConfigured && (
                  <p className="font-mono text-xs text-zinc-400 mt-2">
                    ••••••••••••{currentProvider?.apiKey?.slice(-4)}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-2">
                  {currentProvider?.name} API Key
                </label>
                <input
                  type="password"
                  value={newKey}
                  onChange={(e) => setNewKey(e.target.value)}
                  placeholder="Paste your API key here..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors text-xs"
                />
              </div>

              {error && <p className="text-xs text-red-400">{error}</p>}
              {saved && <p className="text-xs text-emerald-400">✓ API Key tersimpan</p>}

              <button
                onClick={handleSave}
                className="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors text-sm"
              >
                Simpan
              </button>

              {/* Special Input Manual List ID AI for OpenCode */}
              {activeTab === 'opencode' && isConfigured && (
                <>
                  <div className="border-t border-zinc-800 my-4" />
                  <h3 className="text-xs font-semibold text-zinc-350 mb-2">
                    Kelola Model OpenCode Manual
                  </h3>
                  <div className="space-y-3 p-3 rounded-xl bg-zinc-950 border border-zinc-800">
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-550 mb-1">
                        Model ID
                      </label>
                      <input
                        type="text"
                        value={newModelId}
                        onChange={(e) => setNewModelId(e.target.value)}
                        placeholder="e.g., opencode/deepseek-r1-custom"
                        className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-550 mb-1">
                        Nama Tampilan
                      </label>
                      <input
                        type="text"
                        value={newModelName}
                        onChange={(e) => setNewModelName(e.target.value)}
                        placeholder="e.g., DeepSeek R1 Custom"
                        className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors text-xs"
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
                          setError(err instanceof Error ? err.message : 'Gagal menambah model')
                        }
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors text-xs"
                    >
                      Tambah Model OpenCode
                    </button>
                  </div>

                  {/* Custom OpenCode Models List */}
                  {customModels.filter((m) => m.provider === 'opencode').length > 0 && (
                    <div className="space-y-2 mt-4">
                      <p className="text-[10px] font-medium text-zinc-500">
                        Model Kustom Terdaftar:
                      </p>
                      {customModels
                        .filter((m) => m.provider === 'opencode')
                        .map((model) => (
                          <div
                            key={model.model_id}
                            className="flex items-center justify-between p-2 rounded-lg bg-zinc-950 border border-zinc-800"
                          >
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-zinc-200 truncate">
                                {model.display_name}
                              </p>
                              <p className="text-[10px] text-zinc-500 truncate">{model.model_id}</p>
                            </div>
                            <button
                              onClick={() => handleRemoveCustomModel(model.model_id)}
                              className="ml-2 px-2 py-1 rounded text-[10px] bg-red-500/10 text-red-400 hover:bg-red-500/20 transition-colors"
                            >
                              Hapus
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
