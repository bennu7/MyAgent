import { useEffect, useRef, useState } from 'react'
import { useAgents } from '../../hooks/useStores'
import { Agent } from '../../stores/agent-store'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useSettingsStore } from '../../stores/settings-store'

// Role color map — tetap pakai inline untuk warna dinamis per-role
const ROLE_COLORS: Record<string, string> = {
  planner: '#a78bfa',
  executor: '#4ade80',
  reviewer: '#fb923c'
}

function roleDotColor(role: string): string {
  return ROLE_COLORS[role.toLowerCase()] ?? '#71717a'
}

interface Props {
  onOpen?: () => void
  compact?: boolean
}

export default function AgentDropdown({ onOpen, compact }: Props): React.JSX.Element {
  const { agents, activeAgent, setActiveAgent } = useAgents()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  // Close on outside click
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // Close dropdown when settings modal is opened
  useEffect(() => {
    const handleClose = () => setOpen(false)
    window.addEventListener('settings-modal-opened', handleClose)
    return () => window.removeEventListener('settings-modal-opened', handleClose)
  }, [])

  const handleOpen = () => {
    setOpen((v) => !v)
    onOpen?.()
  }

  const syncTokenUsageForSelectedModel = async () => {
    const activeSessionId = useChatSessionStore.getState().activeSessionId
    const selectedModel = useSettingsStore.getState().selectedModel
    if (!activeSessionId || !selectedModel) return

    // Keep AgentDropdown behavior aligned with ModelDropdown when switching agent modes.
    useChatSessionStore.getState().setLastTokenUsage(activeSessionId, null)

    try {
      const usage = await window.api.conversation.getLastModelUsage({
        sessionId: activeSessionId,
        modelId: selectedModel
      })
      if (usage) {
        useChatSessionStore.getState().setLastTokenUsage(activeSessionId, usage)
      }
    } catch (error) {
      console.error('Failed to restore selected model token usage after agent change:', error)
    }
  }

  const handleSelect = (agent: Agent) => {
    setActiveAgent(agent)
    void syncTokenUsageForSelectedModel()
    setOpen(false)
  }

  const handleBroadcast = () => {
    setActiveAgent(null)
    void syncTokenUsageForSelectedModel()
    setOpen(false)
  }

  const displayName = activeAgent ? activeAgent.name : 'Broadcast'
  const displayColor = activeAgent ? roleDotColor(activeAgent.role) : '#71717a'

  return (
    <div ref={ref} className="relative">
      {/* Trigger */}
      <button
        onClick={handleOpen}
        className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border bg-transparent text-muted-foreground text-[11px] whitespace-nowrap cursor-pointer hover:border-foreground/20 hover:text-foreground transition-colors"
      >
        {/* Role dot — warna dinamis tetap inline */}
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: displayColor }} />
        {!compact && <span className="font-medium text-foreground">{displayName}</span>}
        {/* chevron-down */}
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div className="absolute bottom-[calc(100%+4px)] left-0 bg-panel border border-border rounded-lg p-1 min-w-[200px] z-100">
          {/* Section label */}
          <p className="text-[10px] text-muted-foreground tracking-widest uppercase px-2 py-1">
            Agents
          </p>

          {/* Agent items */}
          {agents.map((agent) => {
            const color = roleDotColor(agent.role)
            const isSelected = activeAgent?.id === agent.id
            return (
              <button
                key={agent.id}
                onClick={() => handleSelect(agent)}
                className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md bg-transparent text-left cursor-pointer hover:bg-muted/60 transition-colors"
              >
                {/* Role dot */}
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
                <span className="flex-1">
                  <span className="block text-xs text-foreground">{agent.name}</span>
                </span>
                {isSelected && (
                  <svg
                    width="11"
                    height="11"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#4ade80"
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            )
          })}

          {/* Divider */}
          <div className="h-px bg-border my-1" />

          {/* Broadcast item */}
          <button
            onClick={handleBroadcast}
            className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md bg-transparent text-left cursor-pointer hover:bg-muted/60 transition-colors"
          >
            {/* grid icon */}
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="text-muted-foreground shrink-0"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
            </svg>
            <span className="flex-1 text-xs text-muted-foreground">Broadcast all</span>
            {!activeAgent && (
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="#4ade80"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </button>
        </div>
      )}
    </div>
  )
}
