import { useState, useEffect } from 'react'
import { useSettings } from './hooks/useStores'
import { useTheme } from './hooks/useTheme'
import SettingsModal from './components/SettingsModal'
import AppShell from './components/shell/AppShell'
import { TooltipProvider } from './components/ui/tooltip'

function App(): React.JSX.Element {
  useTheme()
  const { providers } = useSettings()
  const [showSettings, setShowSettings] = useState(false)

  useEffect(() => {
    const isMac = navigator.userAgent.toLowerCase().includes('mac')
    if (isMac) {
      document.documentElement.classList.add('mac-os')
      document.body.classList.add('mac-os')
    }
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
