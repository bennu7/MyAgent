import { useState, useEffect } from 'react'
import { useSettingsStore } from '../stores/settings-store'
import { resolveTheme } from '../lib/theme/theme-types'

/**
 * A hook that returns the active resolved theme ('light' | 'dark' | 'dim')
 * and reactively triggers updates when either the user settings change or the OS-level scheme adjusts.
 */
export function useResolvedTheme(): 'light' | 'dark' | 'dim' {
  const themeSetting = useSettingsStore((s) => s.theme)
  const [resolved, setResolved] = useState<'light' | 'dark' | 'dim'>(() =>
    resolveTheme(themeSetting)
  )

  useEffect(() => {
    const updateTheme = () => {
      setResolved(resolveTheme(themeSetting))
    }

    updateTheme()

    if (themeSetting !== 'system') return

    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', updateTheme)
    return () => mq.removeEventListener('change', updateTheme)
  }, [themeSetting])

  return resolved
}
