import { useState, useEffect } from 'react'
import { useSettings } from './hooks/useStores'
import { useSettingsStore } from './stores/settings-store'
import { useTheme } from './hooks/useTheme'
import { useTransparentShell } from './hooks/useTransparentShell'
import { applyTransparentShell, isMacPlatform } from './lib/shell-transparency'
import SettingsModal from './components/SettingsModal'
import AppShell from './components/shell/AppShell'
import { TooltipProvider } from './components/ui/tooltip'

function App(): React.JSX.Element {
  useTheme()
  useTransparentShell()
  const { providers } = useSettings()
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    if (isMacPlatform()) {
      document.documentElement.classList.add('mac-os')
      document.body.classList.add('mac-os')
    }

    applyTransparentShell(useSettingsStore.getState().transparentShell)
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setShowSettings(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  if (!providers) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-background">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-accent to-accent/70 animate-pulse" />
          <span className="text-muted-foreground text-sm">Loading...</span>
        </div>
      </div>
    )
  }

  return (
    <TooltipProvider>
      <div className="shell-app h-screen bg-transparent text-foreground overflow-hidden">
        <AppShell onOpenSettings={() => setShowSettings(true)} isSettingsOpen={showSettings} />
        {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
      </div>
    </TooltipProvider>
  )
}

export default App
