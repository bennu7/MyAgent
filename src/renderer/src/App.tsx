import { useState, useEffect } from 'react'
import { useSettings } from './hooks/useStores'
import Sidebar from './components/Sidebar'
import ChatPanel from './components/chat/ChatPanel'
import SettingsModal from './components/SettingsModal'

function App(): React.JSX.Element {
  const { providers } = useSettings()
  const [activeTab, setActiveTab] = useState('chat')
  const [showSettings, setShowSettings] = useState(false)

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

  // Loading state
  if (!providers) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-zinc-950">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 animate-pulse" />
          <span className="text-zinc-500 text-sm">Loading...</span>
        </div>
      </div>
    )
  }

  const hasApiKey = Object.values(providers).some((p) => p.apiKey)

  return (
    <div className="flex h-screen bg-zinc-950 text-zinc-100">
      <Sidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onOpenSettings={() => setShowSettings(true)}
        hasApiKey={hasApiKey}
      />

      <main className="flex-1 flex flex-col overflow-hidden">
        {activeTab === 'chat' && <ChatPanel onOpenSettings={() => setShowSettings(true)} />}

        {activeTab === 'terminal' && (
          <div className="flex-1 flex items-center justify-center text-zinc-600">
            <div className="text-center">
              <span className="text-4xl mb-3 block">⌨️</span>
              <p className="text-sm">Terminal — Coming soon</p>
            </div>
          </div>
        )}

        {activeTab === 'artifacts' && (
          <div className="flex-1 flex items-center justify-center text-zinc-600">
            <div className="text-center">
              <span className="text-4xl mb-3 block">📄</span>
              <p className="text-sm">Artifacts — Coming soon</p>
            </div>
          </div>
        )}
      </main>

      {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
    </div>
  )
}

export default App
