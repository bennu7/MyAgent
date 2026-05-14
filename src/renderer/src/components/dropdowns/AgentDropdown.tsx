import { useEffect, useRef, useState } from 'react'
import { useAgents } from '../../hooks/useStores'
import { Agent } from '../../stores/agent-store'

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
}

export default function AgentDropdown({ onOpen }: Props): React.JSX.Element {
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

  const handleOpen = () => {
    setOpen((v) => !v)
    onOpen?.()
  }

  const handleSelect = (agent: Agent) => {
    setActiveAgent(agent)
    setOpen(false)
  }

  const handleBroadcast = () => {
    setActiveAgent(null)
    setOpen(false)
  }

  const displayName = activeAgent ? activeAgent.name : 'Broadcast'
  const displayColor = activeAgent ? roleDotColor(activeAgent.role) : '#71717a'

  return (
    <div ref={ref} className="relative">
      {/* Trigger */}
      <button
        onClick={handleOpen}
        className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-zinc-800 bg-transparent text-zinc-400 text-[11px] whitespace-nowrap cursor-pointer hover:border-zinc-700 hover:text-zinc-300 transition-colors"
      >
        {/* Role dot — warna dinamis tetap inline */}
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: displayColor }} />
        <span className="font-medium text-zinc-200">{displayName}</span>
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
        <div className="absolute bottom-[calc(100%+4px)] left-0 bg-zinc-900 border border-zinc-800 rounded-lg p-1 min-w-[200px] z-100">
          {/* Section label */}
          <p className="text-[10px] text-zinc-700 tracking-widest uppercase px-2 py-1">Agents</p>

          {/* Agent items */}
          {agents.map((agent) => {
            const color = roleDotColor(agent.role)
            const isSelected = activeAgent?.id === agent.id
            return (
              <button
                key={agent.id}
                onClick={() => handleSelect(agent)}
                className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md bg-transparent text-left cursor-pointer hover:bg-zinc-800/60 transition-colors"
              >
                {/* Role dot */}
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: color }} />
                <span className="flex-1">
                  <span className="block text-xs text-zinc-300">{agent.name}</span>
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
          <div className="h-px bg-zinc-800 my-1" />

          {/* Broadcast item */}
          <button
            onClick={handleBroadcast}
            className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md bg-transparent text-left cursor-pointer hover:bg-zinc-800/60 transition-colors"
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
              className="text-zinc-500 shrink-0"
            >
              <rect x="3" y="3" width="7" height="7" />
              <rect x="14" y="3" width="7" height="7" />
              <rect x="3" y="14" width="7" height="7" />
              <rect x="14" y="14" width="7" height="7" />
            </svg>
            <span className="flex-1 text-xs text-zinc-400">Broadcast semua</span>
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
