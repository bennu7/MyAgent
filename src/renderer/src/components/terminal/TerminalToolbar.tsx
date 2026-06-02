import type { TerminalTab } from '../../types/terminal'

interface Props {
  projectId: string | undefined
  activeSession: TerminalTab | null
  onNewSession: () => void
  onKillSession: () => void
  onRefresh: () => void
}

export default function TerminalToolbar({
  projectId,
  activeSession,
  onNewSession,
  onKillSession,
  onRefresh
}: Props): React.JSX.Element {
  return (
    <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-panel shrink-0">
      <div className="flex items-center gap-2">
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
