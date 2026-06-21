import type { TerminalTab } from '../../types/terminal'

interface Props {
  projectId: string | undefined
  activeSession: TerminalTab | null
  onNewSession: () => void
  onKillSession: () => void
  onRefresh: () => void
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

export default function TerminalToolbar({
  projectId,
  activeSession,
  onNewSession,
  onKillSession,
  onRefresh,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const isMac = typeof window !== 'undefined' && navigator.userAgent.toLowerCase().includes('mac')

  return (
    <div
      className="flex items-center justify-between px-4 py-2 border-b border-border bg-panel shrink-0 h-[53px] select-none"
      style={{ WebkitAppRegion: 'drag' } as any}
    >
      <div
        className={`flex items-center gap-2 ${isMac && isSidebarCollapsed ? 'pl-[75px]' : ''}`}
        style={{ WebkitAppRegion: 'no-drag' } as any}
      >
        {isSidebarCollapsed && (
          <button
            onClick={onExpandSidebar}
            title="Tampilkan Sidebar"
            className="flex items-center justify-center w-7 h-7 rounded-md border border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors cursor-pointer mr-1 animate-in fade-in duration-200"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M9 3v18" />
              <path d="M14 9l3 3-3 3" />
            </svg>
          </button>
        )}

        <button
          onClick={onNewSession}
          disabled={!projectId}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:bg-accent/80 transition-colors disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          <span>+</span> New Session
        </button>

        <button
          onClick={onRefresh}
          disabled={!projectId}
          className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted/40 text-xs font-medium transition-colors disabled:opacity-40 cursor-pointer"
          title="Refresh session list"
        >
          🔄
        </button>

        {activeSession && (
          <button
            onClick={onKillSession}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-destructive/20 bg-destructive/5 text-destructive hover:bg-destructive/15 text-xs font-medium transition-colors cursor-pointer"
            title="Close & Terminate Session"
          >
            🗑️ Terminate Session
          </button>
        )}
      </div>

      <div className="flex items-center gap-3">
        {activeSession ? (
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-mono truncate max-w-[320px]">
            <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
            <span className="truncate" title={activeSession.cwd}>
              {activeSession.cwd}
            </span>
          </div>
        ) : (
          <span className="text-[10px] text-muted-foreground">No active session</span>
        )}
      </div>
    </div>
  )
}
