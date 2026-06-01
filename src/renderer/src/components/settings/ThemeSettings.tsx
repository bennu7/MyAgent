import { useState, useEffect } from 'react'
import { useSettingsStore } from '../../stores/settings-store'
import { THEMES } from '../../lib/theme/theme-types'
import type { Theme } from '../../lib/theme/theme-types'

interface Props {
  currentTheme: Theme
  onThemeChange: (theme: Theme) => void
}

const PRESETS = [
  {
    label: "Menlo, Monaco, 'Courier New', monospace (Default Mac)",
    value: "Menlo, Monaco, 'Courier New', monospace"
  },
  { label: 'Fira Code, monospace', value: 'Fira Code, monospace' },
  { label: 'Consolas, Courier New, monospace', value: 'Consolas, Courier New, monospace' },
  { label: 'JetBrains Mono, monospace', value: 'JetBrains Mono, monospace' }
]

export default function ThemeSettings({ currentTheme, onThemeChange }: Props): React.JSX.Element {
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

  const handlePresetChange = (val: string) => {
    setPresetSelection(val)
    if (val !== 'custom') {
      setLocalFontFamily(val)
    }
  }

  const handleSave = async () => {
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
    <div className="space-y-6">
      {/* Tema Section */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
          Tema Aplikasi
        </h3>
        <p className="text-[11px] text-muted-foreground">Pilih tema tampilan aplikasi</p>
        <div className="grid grid-cols-2 gap-2">
          {THEMES.map((t) => {
            const isActive = currentTheme === t.id
            return (
              <button
                key={t.id}
                onClick={() => onThemeChange(t.id)}
                className={`flex flex-col items-center gap-1.5 p-3 rounded-xl border transition-all text-center cursor-pointer ${
                  isActive
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-border bg-background text-muted-foreground hover:border-accent/50 hover:text-foreground'
                }`}
              >
                <span className="text-xl">{t.icon}</span>
                <span className="text-xs font-medium">{t.label}</span>
                <span className="text-[10px] leading-tight opacity-70">{t.description}</span>
              </button>
            )
          })}
        </div>
      </div>

      <hr className="border-border" />

      {/* Terminal Settings Section */}
      <div className="space-y-4">
        <div>
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
            Gaya Teks Terminal
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Konfigurasi jenis font dan ukuran huruf terminal (Tersimpan di SQLite)
          </p>
        </div>

        {/* Font Family */}
        <div className="space-y-2">
          <label className="block text-[11px] font-medium text-muted-foreground">
            Font Family Terminal
          </label>
          <select
            value={presetSelection}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors"
          >
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
            <option value="custom">Font Kustom...</option>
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
            Ukuran Font Terminal (px)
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
                ✓ Pengaturan terminal disimpan ke database
              </span>
            )}
          </div>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-lg text-xs bg-accent hover:bg-accent/80 text-accent-foreground font-semibold shadow-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </div>
    </div>
  )
}
