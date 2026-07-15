import { THEMES } from '../../lib/theme/theme-types'
import type { Theme } from '../../lib/theme/theme-types'
import { isMacPlatform } from '../../lib/shell-transparency'
import { useSettingsStore } from '../../stores/settings-store'

interface Props {
  currentTheme: Theme
  onThemeChange: (theme: Theme) => void
}

function SettingsToggle({
  label,
  description,
  enabled,
  disabled,
  onToggle
}: {
  label: string
  description: string
  enabled: boolean
  disabled?: boolean
  onToggle: () => void
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between p-4 rounded-xl border border-border bg-muted/10">
      <div className="space-y-0.5 pr-4">
        <h4 className="text-xs font-medium text-foreground">{label}</h4>
        <p className="text-[10px] text-muted-foreground">{description}</p>
      </div>

      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none disabled:cursor-not-allowed disabled:opacity-45 ${
          enabled ? 'bg-accent' : 'bg-muted'
        }`}
        aria-label={label}
      >
        <span
          className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow ring-0 transition duration-200 ease-in-out ${
            enabled ? 'translate-x-4' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}

export default function ThemeSettings({ currentTheme, onThemeChange }: Props): React.JSX.Element {
  const { notificationsEnabled, setNotificationsEnabled, transparentShell, setTransparentShell } =
    useSettingsStore()

  const isMac = isMacPlatform()

  return (
    <div className="space-y-6 animate-in fade-in duration-150">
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

      <div className="border-t border-border/50 pt-5 space-y-3">
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
          Transparent Mode
        </h3>
        <p className="text-[11px] text-muted-foreground">
          {isMac
            ? 'Frosted glass panels that blend with the desktop wallpaper'
            : 'Transparent panels are only available on macOS'}
        </p>
        <SettingsToggle
          label="Transparent Shell"
          description="Apply vibrancy blur to the sidebar and right workspace dock"
          enabled={transparentShell}
          disabled={!isMac}
          onToggle={() => void setTransparentShell(!transparentShell)}
        />
      </div>

      <div className="border-t border-border/50 pt-5 space-y-3">
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
          System Notifications
        </h3>
        <SettingsToggle
          label="Desktop Notifications"
          description="Notify when tasks complete or fail when MyAgent is in the background"
          enabled={notificationsEnabled}
          onToggle={() => setNotificationsEnabled(!notificationsEnabled)}
        />
      </div>
    </div>
  )
}
