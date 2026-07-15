import { useEffect } from 'react'
import { applyTransparentShell } from '@renderer/lib/shell-transparency'
import { useSettingsStore } from '@renderer/stores/settings-store'

/**
 * Syncs the transparent shell preference from settings to body data attributes.
 */
export function useTransparentShell(): void {
  const transparentShell = useSettingsStore((s) => s.transparentShell)

  useEffect(() => {
    applyTransparentShell(transparentShell)
  }, [transparentShell])
}
