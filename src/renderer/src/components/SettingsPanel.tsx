import { useState } from 'react'
import { useSettings } from '../hooks/useStores'

export default function SettingsPanel(): React.JSX.Element {
  const { apiKey, setApiKey } = useSettings()
  const [newKey, setNewKey] = useState('')
  const [saved, setSaved] = useState(false)

  const handleSave = async (): Promise<void> => {
    if (!newKey.trim()) return
    await setApiKey(newKey.trim())
    setNewKey('')
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="p-6 max-w-lg">
      <h2 className="text-lg font-semibold text-zinc-200 mb-6">Settings</h2>

      <div className="space-y-6">
        {/* API Key */}
        <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800">
          <label className="block text-sm font-medium text-zinc-400 mb-3">Gemini API Key</label>

          <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 mb-3">
            <p className="text-xs text-zinc-500">Status</p>
            <p
              className={`text-sm font-mono mt-0.5 ${apiKey ? 'text-emerald-400' : 'text-red-400'}`}
            >
              {apiKey ? `Configured (...${apiKey.slice(-4)})` : 'Belum dikonfigurasi'}
            </p>
          </div>

          <div className="flex gap-2">
            <input
              type="password"
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSave()}
              placeholder="Ganti API Key..."
              className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 focus:border-emerald-500 focus:outline-none transition-colors text-sm text-zinc-100"
            />
            <button
              onClick={handleSave}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
            >
              {saved ? '✓ Saved' : 'Update'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
