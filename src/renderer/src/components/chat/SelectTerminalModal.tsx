import { X, Plus } from 'lucide-react'
import { Button } from '../ui/button'

interface TerminalSessionInfo {
  id: string
  projectId: string
  shell: string
  cwd: string
  status: 'active' | 'ended' | 'detached'
  pid?: number
  title?: string
  startedAt: string
}

interface Props {
  isOpen: boolean
  sessions: TerminalSessionInfo[]
  onSelect: (sessionId: string) => void
  onCreateNew: () => void
  onClose: () => void
}

export default function SelectTerminalModal({
  isOpen,
  sessions,
  onSelect,
  onCreateNew,
  onClose
}: Props): React.JSX.Element | null {
  if (!isOpen) return null

  return (
    <div className="fixed inset-0 bg-background/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-panel border border-border rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col animate-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">Select terminal session</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground/70 hover:text-foreground hover:bg-foreground/[0.06] transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-3 max-h-[300px] overflow-y-auto flex flex-col gap-1">
          {sessions.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-6">
              No active terminal sessions.
            </p>
          ) : (
            sessions.map((session) => (
              <div
                key={session.id}
                onClick={() => onSelect(session.id)}
                className="group flex items-center justify-between gap-2 p-3 rounded-lg border border-transparent hover:bg-foreground/[0.04] transition-colors cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`size-1.5 shrink-0 rounded-full ${
                      session.status === 'active' ? 'bg-success' : 'bg-muted-foreground/40'
                    }`}
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground truncate">
                      {session.title || `Terminal (${session.shell.split('/').pop()})`}
                    </p>
                    <p
                      className="text-[10px] text-muted-foreground font-mono truncate mt-0.5"
                      title={session.cwd}
                    >
                      {session.cwd}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-[10px] font-medium text-muted-foreground/0 transition-colors group-hover:text-muted-foreground">
                  Open →
                </span>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="cursor-pointer"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onCreateNew}
            className="bg-accent text-accent-foreground hover:bg-accent/90 cursor-pointer"
          >
            <Plus className="size-3.5" data-icon="inline-start" />
            New session
          </Button>
        </div>
      </div>
    </div>
  )
}
