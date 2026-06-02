import { useState, useEffect } from 'react'
import { useSettings } from './hooks/useStores'
import Sidebar from './components/Sidebar'
import ChatPanel from './components/chat/ChatPanel'
import SettingsModal from './components/SettingsModal'
import TerminalView from './components/terminal/TerminalView'
import ApprovalSheet from './components/ApprovalSheet'
import { TooltipProvider } from './components/ui/tooltip'

function App(): React.JSX.Element {
  const { providers } = useSettings()
  const [activeTab, setActiveTab] = useState('chat')
  const [showSettings, setShowSettings] = useState(false)
  const [activeApproval, setActiveApproval] = useState<{
    id: string
    agentId: string
    command: string
    cwd: string
    riskLevel: 'safe' | 'caution' | 'destructive'
  } | null>(null)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault()
        setShowSettings(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)

    // Listen for agent tool execution approval requests
    const unsubRequest = window.api.agent.onApprovalRequested((data) => {
      setActiveApproval(data)
    })
    // Auto-clear approval if the agent stream ends or errors out
    const unsubEnd = window.api.agent.onStreamEnd(() => {
      setActiveApproval(null)
    })

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      unsubRequest()
      unsubEnd()
    }
  }, [])

  const handleResolveApproval = async (approved: boolean, alwaysAllow?: boolean) => {
    if (activeApproval) {
      await window.api.agent.resolveApproval(activeApproval.id, approved, alwaysAllow)
      setActiveApproval(null)
    }
  }

  // Loading state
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

  const hasApiKey = Object.values(providers).some((p) => p.apiKey)

  return (
    <TooltipProvider>
      <div className="flex h-screen bg-background text-foreground">
        <Sidebar
          activeTab={activeTab}
          onTabChange={setActiveTab}
          onOpenSettings={() => setShowSettings(true)}
          hasApiKey={hasApiKey}
        />

        <main className="flex-1 flex flex-col overflow-hidden">
          {/* Chat — always mounted, visibility toggled to preserve scroll position */}
          <div className={activeTab === 'chat' ? 'flex-1 flex flex-col overflow-hidden' : 'hidden'}>
            <ChatPanel onOpenSettings={() => setShowSettings(true)} />
          </div>

          {/* Terminal — always mounted, visibility toggled to preserve session */}
          <div
            className={activeTab === 'terminal' ? 'flex-1 flex flex-col overflow-hidden' : 'hidden'}
          >
            <TerminalView />
          </div>

          {activeTab === 'artifacts' && (
            <div className="flex-1 flex items-center justify-center text-muted-foreground">
              <div className="text-center">
                <span className="text-4xl mb-3 block">📄</span>
                <p className="text-sm">Artifacts — Coming soon</p>
              </div>
            </div>
          )}
        </main>

        {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}

        {activeApproval && (
          <ApprovalSheet
            isOpen={!!activeApproval}
            agentId={activeApproval.agentId}
            command={activeApproval.command}
            cwd={activeApproval.cwd}
            riskLevel={activeApproval.riskLevel}
            onResolve={handleResolveApproval}
          />
        )}
      </div>
    </TooltipProvider>
  )
}

export default App
