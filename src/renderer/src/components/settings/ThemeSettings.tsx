import { THEMES } from '../../lib/theme/theme-types'
import type { Theme } from '../../lib/theme/theme-types'

interface Props {
  currentTheme: Theme
  onThemeChange: (theme: Theme) => void
}

export default function ThemeSettings({ currentTheme, onThemeChange }: Props): React.JSX.Element {
  return (
    <div className="space-y-6">
      {/* Tema Section */}
      <div className="space-y-3">
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
          App Theme
        </h3>
        <p className="text-[11px] text-muted-foreground">Select the application display theme</p>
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
    </div>
  )
}
