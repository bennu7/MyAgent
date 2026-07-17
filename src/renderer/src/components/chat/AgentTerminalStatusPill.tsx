import { useEffect, useMemo, useState } from 'react'
import { Terminal } from 'lucide-react'
import { useChatSessionStore } from '@renderer/stores/chat-session-store'
import { useProjectStore } from '@renderer/stores/project-store'
import type { ToolCall } from '@renderer/types/chat'
import { extractTerminalToolMeta, getToolChannel, shortSessionId } from '@renderer/lib/tool-channel'
import { cn } from '@renderer/lib/utils'

interface Props {
  isRunning: boolean
  /** Live tool calls for the in-flight assistant message. */
  toolCalls?: ToolCall[]
  className?: string
}

/**
 * Compact status chip shown while the agent is running:
 * "Agent → shell-a · mysql>" so the user sees which PTY is in use.
 */
export default function AgentTerminalStatusPill({
  isRunning,
  toolCalls = [],
  className
}: Props): React.JSX.Element | null {
  const activeProject = useProjectStore((s) => s.activeProject)
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const sessions = useChatSessionStore((s) => s.sessions)
  const boundId = sessions.find((s) => s.id === activeSessionId)?.bound_terminal_session_id ?? null

  const [terminalTitle, setTerminalTitle] = useState<string | null>(null)

  const latestPtyMeta = useMemo(() => {
    for (let i = toolCalls.length - 1; i >= 0; i--) {
      const tc = toolCalls[i]
      if (getToolChannel(tc.toolName) !== 'PTY') continue
      const meta = extractTerminalToolMeta(tc.toolResult)
      if (meta.sessionId || meta.currentPrompt) return meta
      // Executing terminal tool may not have result yet — still show bound.
      if (tc.status === 'executing') {
        return extractTerminalToolMeta(tc.toolResult)
      }
    }
    return {}
  }, [toolCalls])

  const activePtySessionId = latestPtyMeta.sessionId || boundId || null

  useEffect(() => {
    if (!isRunning || !activeProject?.id) {
      setTerminalTitle(null)
      return
    }

    let cancelled = false
    void (async () => {
      try {
        const list = await window.api.terminal.list(activeProject.id)
        const match = activePtySessionId
          ? list.find((s) => s.id === activePtySessionId)
          : list.find((s) => s.status === 'active')
        if (!cancelled) {
          setTerminalTitle(match?.title?.trim() || null)
        }
      } catch {
        if (!cancelled) setTerminalTitle(null)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [isRunning, activeProject?.id, activePtySessionId])

  if (!isRunning) return null

  const displayName =
    terminalTitle || (activePtySessionId ? shortSessionId(activePtySessionId) : null) || 'Auto dock'

  const prompt = latestPtyMeta.currentPrompt?.trim()
  const titleParts = [
    `Agent uses terminal: ${displayName}`,
    activePtySessionId ? `id ${activePtySessionId}` : null,
    prompt ? `prompt ${prompt}` : null
  ].filter(Boolean)

  return (
    <div
      className={cn(
        'flex items-center gap-1.5 px-2 py-1 rounded-md border border-sky-500/30 bg-sky-500/10 text-[10px] text-sky-700 dark:text-sky-300',
        className
      )}
      title={titleParts.join(' · ')}
      role="status"
      aria-live="polite"
    >
      <Terminal className="size-3 shrink-0 opacity-90" aria-hidden />
      <span className="font-medium shrink-0">Agent →</span>
      <span className="truncate font-mono max-w-[10rem]">{displayName}</span>
      {prompt && (
        <>
          <span className="opacity-50 shrink-0">·</span>
          <span className="truncate font-mono max-w-[8rem] opacity-90">{prompt}</span>
        </>
      )}
      {activePtySessionId && (
        <span className="hidden sm:inline tabular-nums opacity-50 shrink-0">
          {shortSessionId(activePtySessionId)}
        </span>
      )}
    </div>
  )
}
