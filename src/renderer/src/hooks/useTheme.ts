import { useEffect } from 'react'
import { useSettingsStore } from '../stores/settings-store'
import { resolveTheme, applyTheme } from '../lib/theme/theme-types'
import type { Theme } from '../lib/theme/theme-types'

export function useTheme(): {
  theme: Theme
  setTheme: (theme: Theme) => Promise<void>
} {
  const theme = useSettingsStore((s) => s.theme)
  const setTheme = useSettingsStore((s) => s.setTheme)

  useEffect(() => {
    const resolved = resolveTheme(theme)
    applyTheme(resolved)
  }, [theme])

  useEffect(() => {
    if (theme !== 'system') return

    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => {
      applyTheme(resolveTheme('system'))
    }
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [theme])

  return { theme, setTheme }
}
