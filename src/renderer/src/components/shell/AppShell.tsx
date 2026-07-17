import { useState, useEffect, useRef, useCallback } from 'react'
import { PanelImperativeHandle } from 'react-resizable-panels'
import { useSettings } from '../../hooks/useStores'
import { useSettingsStore } from '../../stores/settings-store'
import { useProjectStore } from '../../stores/project-store'
import Sidebar from '../Sidebar'
import ChatPanel from '../chat/ChatPanel'
import SelectTerminalModal from '../chat/SelectTerminalModal'
import RightWorkspaceDock from './RightWorkspaceDock'
import AppStatusBar from './AppStatusBar'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../ui/resizable'
import { useWorkspaceLayout } from '../../hooks/shell/useWorkspaceLayout'
import { useGitChangesSync } from '../../hooks/shell/useGitChangesSync'
import { useChatPanelIpc } from '../../hooks/chat/useChatPanelIpc'
import {
  clampPanelWidth,
  RIGHT_DOCK_MAX_PX,
  RIGHT_DOCK_MIN_PX,
  SIDEBAR_DEFAULT_PX,
  SIDEBAR_MAX_PX,
  SIDEBAR_MIN_PX
} from '../../lib/panel-layout-defaults'

interface Props {
  onOpenSettings: () => void
  isSettingsOpen: boolean
}

export default function AppShell({ onOpenSettings, isSettingsOpen }: Props): React.JSX.Element {
  const { providers } = useSettings()
  const isSettingsLoaded = useSettingsStore((s) => s.isLoaded)
  const activeProject = useProjectStore((s) => s.activeProject)

  const [activeTab, setActiveTab] = useState('chat')
  const sidebarRef = useRef<PanelImperativeHandle>(null)
  const lastSidebarWidthRef = useRef(SIDEBAR_DEFAULT_PX)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)

  const {
    showRightDock,
    embeddedSessionId,
    rightDockTab,
    handleRightDockTabChange,
    showSelectModal,
    setShowSelectModal,
    activeSessionsForSelect,
    rightDockPanelRef,
    toggleRightDock,
    openRightDockToTab,
    openSessionPicker,
    selectSession,
    selectTerminalSession,
    handleTerminalRespawned,
    createSessionFromModal,
    addTerminalSession,
    killTerminalSession,
    renameTerminalSession,
    closeRightDock,
    handleRightDockResize
  } = useWorkspaceLayout({ activeProject })

  useGitChangesSync({ projectPath: activeProject?.path, isDockOpen: showRightDock })
  useChatPanelIpc({ handleToggleTerminal: toggleRightDock })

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

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        void toggleSidebar()
        return
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        void toggleRightDock()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleSidebar, toggleRightDock])

  const handleSidebarTerminalClick = useCallback(() => {
    setActiveTab('chat')
    void toggleRightDock()
  }, [toggleRightDock])

  const hasApiKey = Object.values(providers ?? {}).some((p) => p.kind === 'llm' && p.apiKey)

  return (
    <>
      <div className="shell-app flex flex-col h-full min-h-0">
        <ResizablePanelGroup orientation="horizontal" className="flex-1 min-h-0">
          <ResizablePanel
            id="app-sidebar"
            ref={sidebarRef}
            animated
            defaultSize={SIDEBAR_DEFAULT_PX}
            minSize={SIDEBAR_MIN_PX}
            maxSize={SIDEBAR_MAX_PX}
            collapsible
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
              onOpenSettings={onOpenSettings}
              hasApiKey={!isSettingsLoaded || hasApiKey}
              isCollapsed={isSidebarCollapsed}
              onCollapse={() => void toggleSidebar()}
              showRightDock={showRightDock}
              onToggleRightDock={handleSidebarTerminalClick}
            />
          </ResizablePanel>

          <ResizableHandle />

          <ResizablePanel id="app-center" animated defaultSize="75%" minSize="35%">
            <main className="shell-workspace-main flex flex-col overflow-hidden h-full">
              <div
                className={
                  activeTab === 'chat' ? 'flex flex-1 flex-col overflow-hidden h-full' : 'hidden'
                }
              >
                <ChatPanel
                  onOpenSettings={onOpenSettings}
                  isSettingsOpen={isSettingsOpen}
                  isSidebarCollapsed={isSidebarCollapsed}
                  onExpandSidebar={() => void toggleSidebar()}
                  showRightDock={showRightDock}
                  onToggleRightDock={toggleRightDock}
                  onOpenChangesPanel={() => void openRightDockToTab('changes')}
                  embeddedTerminalSessionId={embeddedSessionId}
                  onSelectBoundTerminal={(terminalSessionId) => {
                    selectSession(terminalSessionId)
                  }}
                  onRequestTerminalDock={() => {
                    void openRightDockToTab('terminal')
                  }}
                />
              </div>

              {activeTab === 'artifacts' && (
                <div className="flex flex-1 items-center justify-center text-muted-foreground h-full">
                  <div className="text-center">
                    <span className="text-4xl mb-3 block">📄</span>
                    <p className="text-sm">Artifacts — Coming soon</p>
                  </div>
                </div>
              )}
            </main>
          </ResizablePanel>

          <ResizableHandle disabled={!showRightDock} />

          <ResizablePanel
            id="app-right-dock"
            ref={rightDockPanelRef}
            animated
            collapsible
            collapsedSize={0}
            defaultSize={0}
            minSize={RIGHT_DOCK_MIN_PX}
            maxSize={RIGHT_DOCK_MAX_PX}
            onResize={(size) => {
              if (size.inPixels > 0 && !rightDockPanelRef.current?.isCollapsed()) {
                handleRightDockResize(size.inPixels)
              }
            }}
          >
            <RightWorkspaceDock
              visible={showRightDock}
              sessionId={embeddedSessionId}
              sessions={activeSessionsForSelect}
              activeTab={rightDockTab}
              onTabChange={handleRightDockTabChange}
              onSelectSession={selectTerminalSession}
              onAddTerminal={() => void addTerminalSession()}
              onRenameTerminal={(id, title) => void renameTerminalSession(id, title)}
              onKillTerminal={(id) => void killTerminalSession(id)}
              onOpenSessionPicker={() => void openSessionPicker()}
              onClose={closeRightDock}
              onTerminalRespawned={handleTerminalRespawned}
            />
          </ResizablePanel>
        </ResizablePanelGroup>

        <AppStatusBar />
      </div>

      {showSelectModal && (
        <SelectTerminalModal
          isOpen={showSelectModal}
          sessions={activeSessionsForSelect}
          onSelect={selectSession}
          onCreateNew={() => void createSessionFromModal()}
          onClose={() => setShowSelectModal(false)}
        />
      )}
    </>
  )
}
