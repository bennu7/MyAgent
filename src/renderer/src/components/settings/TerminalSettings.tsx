import { useState, useEffect } from 'react'
import { useSettingsStore } from '../../stores/settings-store'

const PRESETS = [
  {
    label: "Menlo, Monaco, 'Courier New', monospace (Default Mac)",
    value: "Menlo, Monaco, 'Courier New', monospace"
  },
  { label: 'Fira Code, monospace', value: 'Fira Code, monospace' },
  { label: 'Consolas, Courier New, monospace', value: 'Consolas, Courier New, monospace' },
  { label: 'JetBrains Mono, monospace', value: 'JetBrains Mono, monospace' }
]

export default function TerminalSettings(): React.JSX.Element {
  const { terminalFontFamily, terminalFontSize, setTerminalFontFamily, setTerminalFontSize } =
    useSettingsStore()

  const [fontFamily, setLocalFontFamily] = useState(terminalFontFamily)
  const [fontSize, setLocalFontSize] = useState(terminalFontSize)
  const [presetSelection, setPresetSelection] = useState(() => {
    const matched = PRESETS.find((p) => p.value === terminalFontFamily)
    return matched ? matched.value : 'custom'
  })
  const [isSaving, setIsSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  // Sync local state when store is loaded
  useEffect(() => {
    setLocalFontFamily(terminalFontFamily)
    setLocalFontSize(terminalFontSize)
    const matched = PRESETS.find((p) => p.value === terminalFontFamily)
    setPresetSelection(matched ? matched.value : 'custom')
  }, [terminalFontFamily, terminalFontSize])

  const handlePresetChange = (val: string): void => {
    setPresetSelection(val)
    if (val !== 'custom') {
      setLocalFontFamily(val)
    }
  }

  const handleSave = async (): Promise<void> => {
    setIsSaving(true)
    setSaved(false)
    try {
      await setTerminalFontFamily(fontFamily)
      await setTerminalFontSize(fontSize)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      console.error('Failed to save terminal settings:', e)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-6 animate-in fade-in duration-150">
      <div>
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
          Terminal Settings
        </h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Configure terminal font styling and layout properties.
        </p>
      </div>

      <div className="space-y-4">
        {/* Font Family */}
        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-muted-foreground">
            Terminal Font Family
          </label>
          <select
            value={presetSelection}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
          >
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
            <option value="custom">Custom Font...</option>
          </select>

          {presetSelection === 'custom' && (
            <input
              type="text"
              value={fontFamily}
              onChange={(e) => setLocalFontFamily(e.target.value)}
              placeholder="e.g. Menlo, Monaco, Courier New, monospace"
              className="w-full mt-2 px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors"
            />
          )}
        </div>

        {/* Font Size */}
        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-muted-foreground">
            Terminal Font Size (px)
          </label>
          <input
            type="number"
            min={8}
            max={24}
            value={fontSize}
            onChange={(e) => setLocalFontSize(parseInt(e.target.value, 10) || 12)}
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors"
          />
        </div>

        {/* Saved Alert / Feedback */}
        <div className="flex items-center justify-between pt-2">
          <div>
            {saved && (
              <span className="text-xs text-emerald-500 font-medium">
                ✓ Terminal settings saved to database
              </span>
            )}
          </div>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-lg text-xs bg-accent hover:bg-accent/80 text-accent-foreground font-semibold shadow-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  )
}
