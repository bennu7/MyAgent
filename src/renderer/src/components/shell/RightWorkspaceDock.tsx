import { useState, useCallback } from 'react'
import TerminalPane from '../terminal/TerminalPane'
import WorkspaceChangesPane from './WorkspaceChangesPane'
import CodebaseHealthPane from './CodebaseHealthPane'
import TerminalDockSessionTabs from './TerminalDockSessionTabs'
import { cn } from '@renderer/lib/utils'
import { useProjectStore } from '@renderer/stores/project-store'
import { useChatSessionStore } from '@renderer/stores/chat-session-store'

export type WorkspaceDockTab = 'changes' | 'terminal' | 'health'

const DOCK_TABS: { id: WorkspaceDockTab; label: string }[] = [
  { id: 'changes', label: 'Changes' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'health', label: 'Health' }
]

interface TerminalSessionRow {
  id: string
  title?: string
  status?: 'active' | 'detached' | 'ended'
}

interface Props {
  visible: boolean
  sessionId: string | null
  sessions: TerminalSessionRow[]
  activeTab: WorkspaceDockTab
  onTabChange: (tab: WorkspaceDockTab) => void
  onSelectSession: (id: string) => void
  onAddTerminal: () => void
  onRenameTerminal: (id: string, title: string) => void
  onKillTerminal: (id: string) => void
  onOpenSessionPicker: () => void
  onClose: () => void
  /** After respawn, parent switches embedded session to the new live PTY. */
  onTerminalRespawned?: (newSessionId: string, previousSessionId: string) => void
}

export default function RightWorkspaceDock({
  visible,
  sessionId,
  sessions,
  activeTab,
  onTabChange,
  onSelectSession,
  onAddTerminal,
  onRenameTerminal,
  onKillTerminal,
  onOpenSessionPicker,
  onClose,
  onTerminalRespawned
}: Props): React.JSX.Element | null {
  const [changesCount, setChangesCount] = useState(0)
  const activeProject = useProjectStore((s) => s.activeProject)
  const activeChatSessionId = useChatSessionStore((s) => s.activeSessionId)
  const chatSessions = useChatSessionStore((s) => s.sessions)
  const boundTerminalSessionId =
    chatSessions.find((s) => s.id === activeChatSessionId)?.bound_terminal_session_id ?? null

  const handleChangesCount = useCallback((count: number) => {
    setChangesCount(count)
  }, [])

  if (!visible) {
    return null
  }

  return (
    <div className="shell-dock w-full h-full flex flex-col overflow-hidden border-l border-border">
      <div className="shell-dock-header flex flex-col gap-2 px-3 py-2 border-b border-border shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div
            className="flex p-0.5 rounded-lg bg-muted/40 border border-border/50"
            role="tablist"
            aria-label="Workspace dock panels"
          >
            {DOCK_TABS.map((tab) => {
              const isActive = activeTab === tab.id
              const showCount = tab.id === 'changes' && changesCount > 0

              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onTabChange(tab.id)}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wide transition-colors cursor-pointer',
                    isActive
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                  {showCount && (
                    <span className="ml-1 text-[9px] font-bold text-accent">{changesCount}</span>
                  )}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer text-xs shrink-0"
            title="Close panel"
            aria-label="Close workspace panel"
          >
            ✕
          </button>
        </div>

        {activeTab === 'terminal' && (
          <TerminalDockSessionTabs
            sessions={sessions}
            activeSessionId={sessionId}
            boundSessionId={boundTerminalSessionId}
            onSelectSession={onSelectSession}
            onAddSession={onAddTerminal}
            onKillSession={onKillTerminal}
            onRenameSession={onRenameTerminal}
            onOpenSessionPicker={onOpenSessionPicker}
          />
        )}
      </div>

      {activeTab === 'changes' ? (
        <WorkspaceChangesPane
          projectPath={activeProject?.path}
          onCountChange={handleChangesCount}
        />
      ) : activeTab === 'health' ? (
        <CodebaseHealthPane projectPath={activeProject?.path} />
      ) : (
        <TerminalPane sessionId={sessionId} onRespawned={onTerminalRespawned} />
      )}
    </div>
  )
}
