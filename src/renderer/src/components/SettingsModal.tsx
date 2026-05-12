import { useState, useEffect, useRef } from 'react'
import { useSettings } from '../hooks/useStores'

interface Props {
  onClose: () => void
}

export default function SettingsModal({ onClose }: Props): React.JSX.Element {
  const { apiKey, setApiKey } = useSettings()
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

  const handleSave = async (): Promise<void> => {
    if (!newKey.trim()) {
      setError('API Key tidak boleh kosong')
      return
    }
    setError('')
    try {
      await setApiKey(newKey.trim())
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

        {/* Content */}
        <div className="p-6 space-y-5">
          {/* API Key Section */}
          <div>
            <label className="block text-sm font-medium text-zinc-400 mb-2">Gemini API Key</label>

            {/* Current status */}
            <div className="p-3 rounded-xl bg-zinc-950 border border-zinc-800 mb-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">Status</span>
                <span
                  className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                    apiKey
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                  }`}
                >
                  {apiKey ? 'Aktif' : 'Belum dikonfigurasi'}
                </span>
              </div>
              {apiKey && (
                <p className="font-mono text-sm text-zinc-400 mt-2">
                  ••••••••••••{apiKey.slice(-4)}
                </p>
              )}
            </div>

            {/* Input */}
            <div className="flex gap-2">
              <input
                type="password"
                value={newKey}
                onChange={(e) => {
                  setNewKey(e.target.value)
                  setError('')
                  setSaved(false)
                }}
                onKeyDown={(e) => e.key === 'Enter' && handleSave()}
                placeholder={apiKey ? 'Ganti API Key...' : 'Masukkan API Key...'}
                className="flex-1 px-4 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 focus:outline-none transition-all text-sm text-zinc-100 placeholder-zinc-600"
              />
              <button
                onClick={handleSave}
                disabled={!newKey.trim()}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {saved ? '✓' : 'Simpan'}
              </button>
            </div>
            {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          </div>

          {/* Info */}
          <p className="text-[11px] text-zinc-600 leading-relaxed">
            API Key disimpan terenkripsi di OS Keychain lokal menggunakan Electron safeStorage.
            Tidak pernah dikirim ke server manapun.
          </p>
        </div>
      </div>
    </div>
  )
}
