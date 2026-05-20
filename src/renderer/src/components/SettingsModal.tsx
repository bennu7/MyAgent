import { useState, useEffect, useRef } from 'react'
import { useSettings } from '../hooks/useStores'

interface Props {
  onClose: () => void
}

const PROVIDERS = [
  { id: 'gemini', name: 'Google Gemini', icon: '🔵' },
  { id: 'openai', name: 'OpenAI', icon: '⚫' },
  { id: 'openrouter', name: 'OpenRouter', icon: '🌐' }
]

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { providers, setProviderApiKey } = useSettings()
  const [activeTab, setActiveTab] = useState('gemini')
  const [newKey, setNewKey] = useState('')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const overlayRef = useRef<HTMLDivElement>(null)

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  const currentProvider = providers[activeTab]
  const isConfigured = !!currentProvider?.apiKey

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
        <div className="flex border-b border-zinc-800 bg-zinc-950/50">
          {PROVIDERS.map((provider) => (
            <button
              key={provider.id}
              onClick={() => {
                setActiveTab(provider.id)
                setNewKey('')
                setError('')
              }}
              className={`flex-1 px-4 py-3 text-sm font-medium transition-colors border-b-2 ${
                activeTab === provider.id
                  ? 'border-emerald-500 text-emerald-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-300'
              }`}
            >
              <span className="mr-2">{provider.icon}</span>
              {provider.name}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* Status */}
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
              <p className="font-mono text-sm text-zinc-400 mt-2">
                ••••••••••••{currentProvider?.apiKey?.slice(-4)}
              </p>
            )}
          </div>

          {/* API Key Input */}
          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-2">
              {currentProvider?.name} API Key
            </label>
            <input
              type="password"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="Paste your API key here..."
              className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
            />
          </div>

          {/* Error */}
          {error && <p className="text-sm text-red-400">{error}</p>}

          {/* Success */}
          {saved && <p className="text-sm text-emerald-400">✓ API Key tersimpan</p>}

          {/* Save Button */}
          <button
            onClick={handleSave}
            className="w-full px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium transition-colors"
          >
            Simpan
          </button>
        </div>
      </div>
    </div>
  )
}
