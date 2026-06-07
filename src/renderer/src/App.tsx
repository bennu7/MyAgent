import { useState, useEffect, useRef, useCallback } from 'react'
import { useSettings } from './hooks/useStores'
import Sidebar from './components/Sidebar'
import ChatPanel from './components/chat/ChatPanel'
import SettingsModal from './components/SettingsModal'
import TerminalView from './components/terminal/TerminalView'
import ApprovalSheet from './components/ApprovalSheet'
import { TooltipProvider } from './components/ui/tooltip'
import { PanelImperativeHandle } from 'react-resizable-panels'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from './components/ui/resizable'
import {
  clampPanelWidth,
  SIDEBAR_DEFAULT_PX,
  SIDEBAR_MAX_PX,
  SIDEBAR_MIN_PX
} from './lib/panel-layout-defaults'

function App(): React.JSX.Element {
  const { providers } = useSettings()
  const [activeTab, setActiveTab] = useState('chat')
  const [showSettings, setShowSettings] = useState(false)
  const sidebarRef = useRef<PanelImperativeHandle>(null)
  const lastSidebarWidthRef = useRef(SIDEBAR_DEFAULT_PX)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)

  const getSidebarOpenWidthPx = useCallback(() => {
    const width =
      lastSidebarWidthRef.current >= SIDEBAR_MIN_PX
        ? lastSidebarWidthRef.current
        : SIDEBAR_DEFAULT_PX
    return clampPanelWidth(width, SIDEBAR_MIN_PX, SIDEBAR_MAX_PX)
  }, [])

  const toggleSidebar = useCallback(() => {
    const panel = sidebarRef.current
    if (!panel) return

    // Prefer React state from onResize; panel.isCollapsed() can desync when nested
    // panels (e.g. chat terminal) change the outer group layout.
    const shouldExpand = isSidebarCollapsed || panel.isCollapsed()

    if (shouldExpand) {
      panel.expand()
      const target = getSidebarOpenWidthPx()
      if (Math.abs(panel.getSize().inPixels - target) >= 1) {
        panel.resize(target)
      }
      setIsSidebarCollapsed(false)
      return
    }

    const width = panel.getSize().inPixels
    if (width >= SIDEBAR_MIN_PX) {
      lastSidebarWidthRef.current = width
    }
    panel.collapse()
    setIsSidebarCollapsed(true)
  }, [getSidebarOpenWidthPx, isSidebarCollapsed])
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
        void toggleSidebar()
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
  }, [toggleSidebar])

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

  const hasApiKey = Object.values(providers).some((p) => p.kind === 'llm' && p.apiKey)

  return (
    <TooltipProvider>
      <div className="h-screen bg-background text-foreground overflow-hidden">
        <ResizablePanelGroup orientation="horizontal">
          <ResizablePanel
            id="app-sidebar"
            ref={sidebarRef}
            animated
            defaultSize={SIDEBAR_DEFAULT_PX}
            minSize={SIDEBAR_MIN_PX}
            maxSize={SIDEBAR_MAX_PX}
            collapsible={true}
            collapsedSize={0}
            onResize={(size) => {
              if (size.inPixels > 0 && !sidebarRef.current?.isCollapsed()) {
                lastSidebarWidthRef.current = size.inPixels
              }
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
              onCollapse={() => void toggleSidebar()}
            />
          </ResizablePanel>

          <ResizableHandle />

          <ResizablePanel id="app-main" animated defaultSize={'82%'}>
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
                  onExpandSidebar={() => void toggleSidebar()}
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
                  onExpandSidebar={() => void toggleSidebar()}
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
