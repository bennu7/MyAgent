import { useState, useEffect, useRef } from 'react'
import { useSettings } from './hooks/useStores'
import Sidebar from './components/Sidebar'
import ChatPanel from './components/chat/ChatPanel'
import SettingsModal from './components/SettingsModal'
import TerminalView from './components/terminal/TerminalView'
import ApprovalSheet from './components/ApprovalSheet'
import { TooltipProvider } from './components/ui/tooltip'
import { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from './components/ui/resizable'

function App(): React.JSX.Element {
  const { providers } = useSettings()
  const [activeTab, setActiveTab] = useState('chat')
  const [showSettings, setShowSettings] = useState(false)
  const sidebarRef = useRef<PanelImperativeHandle>(null)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        if (sidebarRef.current) {
          if (sidebarRef.current.isCollapsed()) {
            sidebarRef.current.expand()
          } else {
            sidebarRef.current.collapse()
          }
        }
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
      <div className="h-screen bg-background text-foreground overflow-hidden">
        <ResizablePanelGroup orientation="horizontal">
          <ResizablePanel
            ref={sidebarRef}
            defaultSize={160}
            minSize={160}
            maxSize={280}
            collapsible={true}
            collapsedSize={0}
            onResize={(size) => {
              if (size.asPercentage === 0) {
                setIsSidebarCollapsed(true)
              } else {
                setIsSidebarCollapsed(false)
              }
            }}
          >
            <Sidebar
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onOpenSettings={() => setShowSettings(true)}
              hasApiKey={hasApiKey}
              isCollapsed={isSidebarCollapsed}
              onCollapse={() => sidebarRef.current?.collapse()}
            />
          </ResizablePanel>

          <ResizableHandle />

          <ResizablePanel defaultSize={82}>
            <main className="flex-1 flex flex-col overflow-hidden h-full">
              {/* Chat — always mounted, visibility toggled to preserve scroll position */}
              <div
                className={
                  activeTab === 'chat' ? 'flex-1 flex flex-col overflow-hidden h-full' : 'hidden'
                }
              >
                <ChatPanel
                  onOpenSettings={() => setShowSettings(true)}
                  isSidebarCollapsed={isSidebarCollapsed}
                  onExpandSidebar={() => sidebarRef.current?.expand()}
                />
              </div>

              {/* Terminal — always mounted, visibility toggled to preserve session */}
              <div
                className={
                  activeTab === 'terminal'
                    ? 'flex-1 flex flex-col overflow-hidden h-full'
                    : 'hidden'
                }
              >
                <TerminalView
                  isSidebarCollapsed={isSidebarCollapsed}
                  onExpandSidebar={() => sidebarRef.current?.expand()}
                />
              </div>

              {activeTab === 'artifacts' && (
                <div className="flex-1 flex items-center justify-center text-muted-foreground h-full">
                  <div className="text-center">
                    <span className="text-4xl mb-3 block">📄</span>
                    <p className="text-sm">Artifacts — Coming soon</p>
                  </div>
                </div>
              )}
            </main>
          </ResizablePanel>
        </ResizablePanelGroup>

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
