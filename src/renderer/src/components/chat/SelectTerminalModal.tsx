import React from 'react'

interface TerminalSessionInfo {
  id: string
  projectId: string
  shell: string
  cwd: string
  status: 'active' | 'ended'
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
    <div className="fixed inset-0 bg-background/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-popover border border-border rounded-xl shadow-xl w-full max-w-md overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-panel">
          <h3 className="text-sm font-semibold text-foreground">Select Terminal Session</h3>
          <button
            onClick={onClose}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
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
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div className="p-4 max-h-[300px] overflow-y-auto flex flex-col gap-2">
          {sessions.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">
              No active terminal sessions.
            </p>
          ) : (
            sessions.map((session) => (
              <div
                key={session.id}
                onClick={() => onSelect(session.id)}
                className="group flex items-center justify-between p-3 rounded-lg border border-border bg-muted/10 hover:border-accent/40 hover:bg-accent/5 transition-all cursor-pointer"
              >
                <div className="min-w-0 pr-2">
                  <p className="text-xs font-semibold text-foreground truncate">
                    {session.title || `Terminal (${session.shell.split('/').pop()})`}
                  </p>
                  <p
                    className="text-[10px] text-muted-foreground font-mono truncate mt-0.5"
                    title={session.cwd}
                  >
                    {session.cwd}
                  </p>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelect(session.id)
                  }}
                  className="px-2.5 py-1 rounded bg-accent text-accent-foreground text-[10px] font-medium hover:bg-accent/80 transition-colors shrink-0 cursor-pointer"
                >
                  Select
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-panel">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted text-xs font-medium transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={onCreateNew}
            className="px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-semibold hover:bg-accent/80 transition-colors cursor-pointer"
          >
            + New Session
          </button>
        </div>
      </div>
    </div>
  )
}
