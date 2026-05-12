import { useState } from 'react'

interface Props {
  onComplete: () => void
}

export default function ApiKeySetup({ onComplete }: Props): React.JSX.Element {
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSave = async (): Promise<void> => {
    if (!key.trim()) {
      setError('API Key tidak boleh kosong')
      return
    }
    setSaving(true)
    setError('')
    try {
      await window.api.settings.setApiKey(key.trim())
      onComplete()
    } catch {
      setError('Gagal menyimpan API Key')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-zinc-950">
      <div className="w-full max-w-md p-8 rounded-2xl bg-zinc-900/80 border border-zinc-800 shadow-2xl backdrop-blur-sm">
        {/* Logo */}
        <div className="flex items-center gap-3 mb-8">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 flex items-center justify-center text-white font-bold text-lg shadow-lg shadow-emerald-500/20">
            M
          </div>
          <div>
            <h1 className="text-xl font-bold text-zinc-100">MyAgent</h1>
            <p className="text-xs text-zinc-500">AI Engineering Workspace</p>
          </div>
        </div>

        {/* Form */}
        <div className="mb-6">
          <label className="block text-sm font-medium mb-2 text-zinc-400">Gemini API Key</label>
          <input
            type="password"
            value={key}
            onChange={(e) => {
              setKey(e.target.value)
              setError('')
            }}
            onKeyDown={(e) => e.key === 'Enter' && handleSave()}
            placeholder="AIza..."
            className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/30 focus:outline-none transition-all text-zinc-100 placeholder-zinc-600"
          />
          {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-white font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-emerald-500/20"
        >
          {saving ? 'Menyimpan...' : 'Mulai Workspace'}
        </button>

        <p className="mt-4 text-xs text-zinc-600 text-center">
          Key disimpan terenkripsi di OS Keychain lokal. Tidak pernah dikirim ke server manapun.
        </p>
      </div>
    </div>
  )
}
