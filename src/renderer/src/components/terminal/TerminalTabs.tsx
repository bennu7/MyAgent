import type { TerminalTab } from '../../types/terminal'

interface Props {
  sessions: TerminalTab[]
  activeSessionId: string | null
  onSelectSession: (id: string) => void
  onCloseSession: (id: string) => void
}

export default function TerminalTabs({
  sessions,
  activeSessionId,
  onSelectSession,
  onCloseSession
}: Props): React.JSX.Element {
  if (sessions.length === 0) return <div className="h-0" />

  return (
    <div className="flex border-b border-border bg-panel shrink-0 overflow-x-auto scrollbar-none">
      {sessions.map((tab) => {
        const isActive = activeSessionId === tab.id
        return (
          <div
            key={tab.id}
            onClick={() => onSelectSession(tab.id)}
            className={`group flex items-center gap-2 px-4 py-2 text-xs font-medium border-r border-border transition-all cursor-pointer select-none ${
              isActive
                ? 'bg-background text-accent border-b-2 border-b-accent'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                tab.status === 'active' ? 'bg-accent' : 'bg-muted-foreground'
              }`}
            />
            <span className="truncate max-w-[120px]" title={tab.title}>
              {tab.title}
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation()
                onCloseSession(tab.id)
              }}
              className="w-4 h-4 rounded flex items-center justify-center text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 transition-colors text-[9px]"
              title="Tutup sesi"
            >
              ✕
            </button>
          </div>
        )
      })}
    </div>
  )
}
