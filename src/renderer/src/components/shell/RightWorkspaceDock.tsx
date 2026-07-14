import { useState, useCallback } from 'react'
import TerminalPane from '../terminal/TerminalPane'
import WorkspaceChangesPane from './WorkspaceChangesPane'
import { cn } from '@renderer/lib/utils'
import { useProjectStore } from '@renderer/stores/project-store'

type DockTab = 'changes' | 'terminal'

const DOCK_TABS: { id: DockTab; label: string }[] = [
  { id: 'changes', label: 'Changes' },
  { id: 'terminal', label: 'Terminal' }
]

interface TerminalSessionRow {
  id: string
  title?: string
}

interface Props {
  visible: boolean
  sessionId: string | null
  sessions: TerminalSessionRow[]
  onSwitchSession: () => void
  onClose: () => void
}

export default function RightWorkspaceDock({
  visible,
  sessionId,
  sessions,
  onSwitchSession,
  onClose
}: Props): React.JSX.Element | null {
  const [activeTab, setActiveTab] = useState<DockTab>('terminal')
  const [changesCount, setChangesCount] = useState(0)
  const activeProject = useProjectStore((s) => s.activeProject)

  const handleChangesCount = useCallback((count: number) => {
    setChangesCount(count)
  }, [])

  if (!visible || !sessionId) {
    return null
  }

  const sessionTitle = sessions.find((s) => s.id === sessionId)?.title ?? 'Terminal'

  return (
    <div className="shell-dock w-full h-full flex flex-col overflow-hidden border-l border-border">
      <div className="shell-dock-header flex flex-col gap-2 px-3 py-2.5 border-b border-border shrink-0">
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
                  onClick={() => setActiveTab(tab.id)}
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

          <div className="flex items-center gap-1 shrink-0">
            {activeTab === 'terminal' && (
              <button
                type="button"
                onClick={onSwitchSession}
                className="px-2 py-1 text-[10px] border border-border/60 rounded-md hover:bg-muted/80 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              >
                Switch
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors cursor-pointer text-xs"
              title="Close panel"
              aria-label="Close workspace panel"
            >
              ✕
            </button>
          </div>
        </div>

        {activeTab === 'terminal' && (
          <div className="flex items-center gap-1.5 min-w-0 pl-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse shrink-0" />
            <span className="text-[11px] font-medium font-mono truncate text-muted-foreground">
              {sessionTitle}
            </span>
          </div>
        )}
      </div>

      {activeTab === 'changes' ? (
        <WorkspaceChangesPane
          projectPath={activeProject?.path}
          onCountChange={handleChangesCount}
        />
      ) : (
        <TerminalPane sessionId={sessionId} />
      )}
    </div>
  )
}
