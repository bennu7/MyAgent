import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, AlertTriangle, Check } from 'lucide-react'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useProjectStore } from '../../stores/project-store'
import { cn } from '@renderer/lib/utils'
interface PlaybookDefinition {
  id: string
  label: string
  description?: string
  expected_prompt_patterns: string[]
  bound_terminal_hint?: boolean
  agent_guidance_en: string
  agent_guidance_id: string
  source: 'builtin' | 'project'
}

interface Props {
  onOpen?: () => void
  compact?: boolean
}

/**
 * Compact dropdown to attach an interactive terminal playbook to the active chat.
 * Playbooks never store credentials — only session assumptions for the agent.
 */
export default function PlaybookDropdown({ onOpen, compact }: Props): React.JSX.Element {
  const activeProject = useProjectStore((s) => s.activeProject)
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const sessions = useChatSessionStore((s) => s.sessions)
  const updatePlaybook = useChatSessionStore((s) => s.updatePlaybook)

  const activeChat = sessions.find((s) => s.id === activeSessionId)
  const selectedId = activeChat?.playbook_id ?? null
  const boundTerminalId = activeChat?.bound_terminal_session_id ?? null

  const [open, setOpen] = useState(false)
  const [playbooks, setPlaybooks] = useState<PlaybookDefinition[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [matchHint, setMatchHint] = useState<{
    matched: boolean
    message: string
  } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const loadPlaybooks = useCallback(async () => {
    if (!activeProject?.id) {
      setPlaybooks([])
      return
    }
    setIsLoading(true)
    try {
      const result = await window.api.playbook.list(activeProject.id)
      setPlaybooks(result.playbooks ?? [])
    } catch (err) {
      console.error('Failed to list playbooks:', err)
      setPlaybooks([])
    } finally {
      setIsLoading(false)
    }
  }, [activeProject?.id])

  const refreshMatch = useCallback(async () => {
    if (!activeProject?.id || !selectedId) {
      setMatchHint(null)
      return
    }
    try {
      const result = await window.api.playbook.matchPrompt({
        projectId: activeProject.id,
        playbookId: selectedId,
        terminalSessionId: boundTerminalId
      })
      if (result.success) {
        setMatchHint({
          matched: result.matched,
          message: result.message || ''
        })
      } else {
        setMatchHint({ matched: false, message: result.error || 'Match check failed' })
      }
    } catch {
      setMatchHint(null)
    }
  }, [activeProject?.id, selectedId, boundTerminalId])

  useEffect(() => {
    void loadPlaybooks()
  }, [loadPlaybooks])

  useEffect(() => {
    void refreshMatch()
  }, [refreshMatch])

  useEffect(() => {
    if (!open) return
    void loadPlaybooks()
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open, loadPlaybooks])

  useEffect(() => {
    const handleClose = () => setOpen(false)
    window.addEventListener('settings-modal-opened', handleClose)
    return () => window.removeEventListener('settings-modal-opened', handleClose)
  }, [])

  const selected = playbooks.find((p) => p.id === selectedId)

  const handleOpen = () => {
    if (!activeProject?.id || !activeSessionId) return
    setOpen((v) => !v)
    onOpen?.()
  }

  const handleSelect = async (playbookId: string) => {
    if (!activeSessionId) return
    try {
      await updatePlaybook(activeSessionId, playbookId)
      setOpen(false)
    } catch (err) {
      console.error('Failed to set playbook:', err)
    }
  }

  const handleClear = async () => {
    if (!activeSessionId) return
    try {
      await updatePlaybook(activeSessionId, null)
      setMatchHint(null)
      setOpen(false)
    } catch (err) {
      console.error('Failed to clear playbook:', err)
    }
  }

  const label = !activeProject?.id
    ? 'No project'
    : !activeSessionId
      ? 'No chat'
      : selected
        ? selected.label.slice(0, 16)
        : 'Playbook'

  const title = selected
    ? matchHint
      ? `${selected.label}: ${matchHint.message}`
      : `Playbook: ${selected.label} (no credentials — terminal state only)`
    : 'Interactive session playbook — SOP for agent, never stores passwords'

  const disabled = !activeProject?.id || !activeSessionId
  const warnMismatch = !!selected && matchHint && !matchHint.matched

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={handleOpen}
        disabled={disabled}
        title={title}
        aria-label="Select interactive playbook"
        className={cn(
          'flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border bg-transparent text-muted-foreground text-[11px] whitespace-nowrap cursor-pointer hover:border-foreground/20 hover:text-foreground transition-colors max-w-[150px]',
          disabled && 'opacity-50 cursor-not-allowed',
          selected && !warnMismatch && 'border-accent/30 text-foreground',
          warnMismatch && 'border-amber-500/50 text-foreground'
        )}
      >
        {warnMismatch ? (
          <AlertTriangle className="size-3 shrink-0 text-amber-500" />
        ) : (
          <BookOpen className="size-3 shrink-0 opacity-80" />
        )}
        <span className={cn('font-medium', compact && 'truncate')}>{label}</span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          className="shrink-0 opacity-70"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          className={cn(
            // Anchor to the right so the menu grows left into the chat column
            // (avoids clipping against the right workspace dock).
            'absolute bottom-[calc(100%+4px)] right-0 z-[200]',
            'w-[min(280px,calc(100vw-2rem))] max-h-[min(320px,50vh)] overflow-y-auto overflow-x-hidden',
            'bg-panel border border-border rounded-lg p-1 shadow-lg'
          )}
        >
          <p className="text-[10px] text-muted-foreground tracking-widest uppercase px-2 py-1">
            Session playbook
          </p>
          <p className="px-2 pb-1.5 text-[10px] text-muted-foreground leading-snug">
            Tells the agent the terminal state (e.g. already in mysql). Never stores passwords.
          </p>

          {warnMismatch && matchHint && (
            <div className="mx-1 mb-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10px] text-foreground break-words whitespace-pre-wrap max-h-20 overflow-y-auto">
              {matchHint.message}
            </div>
          )}

          {isLoading && <p className="px-2 py-1.5 text-[11px] text-muted-foreground">Loading…</p>}

          {!isLoading &&
            playbooks.map((pb) => {
              const isSelected = selectedId === pb.id
              return (
                <button
                  key={pb.id}
                  type="button"
                  onClick={() => void handleSelect(pb.id)}
                  className={cn(
                    'flex items-start gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer transition-colors',
                    isSelected ? 'bg-muted/60' : 'hover:bg-muted/60'
                  )}
                  title={pb.description}
                >
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="text-xs text-foreground truncate">{pb.label}</span>
                      {pb.source === 'builtin' && (
                        <span className="text-[9px] uppercase tracking-wide text-muted-foreground">
                          built-in
                        </span>
                      )}
                    </span>
                    {pb.description && (
                      <span className="block text-[10px] text-muted-foreground truncate mt-0.5">
                        {pb.description}
                      </span>
                    )}
                  </span>
                  {isSelected && <Check className="size-3 shrink-0 text-green-500 mt-0.5" />}
                </button>
              )
            })}

          <div className="h-px bg-border my-1" />
          <button
            type="button"
            onClick={() => void handleClear()}
            className="flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer hover:bg-muted/60"
          >
            <span className="text-xs text-muted-foreground">No playbook</span>
            {!selectedId && <Check className="size-3 shrink-0 text-green-500 ml-auto" />}
          </button>
        </div>
      )}
    </div>
  )
}
