import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useXterm } from '../../hooks/terminal/useXterm'
import { cn } from '@renderer/lib/utils'

interface Props {
  sessionId: string | null
  /** Called after a successful respawn so the dock can switch to the new session id. */
  onRespawned?: (newSessionId: string, previousSessionId: string) => void
}

export default function TerminalPane({ sessionId, onRespawned }: Props): React.JSX.Element {
  const { containerRef, fit } = useXterm(sessionId)
  const [status, setStatus] = useState<'active' | 'detached' | 'ended' | null>(null)
  const [isRespawning, setIsRespawning] = useState(false)

  const refreshStatus = useCallback(async () => {
    if (!sessionId) {
      setStatus(null)
      return
    }
    try {
      const attached = await window.api.terminal.attach(sessionId)
      setStatus(attached.session.status)
    } catch {
      setStatus(null)
    }
  }, [sessionId])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  useEffect(() => {
    if (sessionId) {
      const timer = setTimeout(fit, 100)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [sessionId, fit])

  const handleRespawn = async () => {
    if (!sessionId || isRespawning) return
    setIsRespawning(true)
    try {
      const { session, previousSessionId } = await window.api.terminal.respawn(sessionId)
      onRespawned?.(session.id, previousSessionId)
      setStatus('active')
    } catch (err) {
      console.error('Failed to respawn terminal:', err)
    } finally {
      setIsRespawning(false)
    }
  }

  if (!sessionId) {
    return (
      <div className="shell-terminal flex-1 flex flex-col items-center justify-center text-terminal-foreground p-6 text-center select-none">
        <span className="text-4xl mb-3">⌨️</span>
        <h3 className="text-sm font-semibold text-terminal-foreground">No Terminal Session</h3>
        <p className="text-xs mt-1 max-w-xs text-terminal-foreground/60">
          Create a new terminal session using the plus button in the toolbar to start executing
          commands.
        </p>
      </div>
    )
  }

  const isDetached = status === 'detached'

  return (
    <div className="shell-terminal flex-1 min-h-0 w-full flex flex-col overflow-hidden relative">
      {isDetached && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-border/60 bg-panel/70 backdrop-blur-md supports-[backdrop-filter]:bg-panel/55">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-foreground">Restored session (read-only)</p>
            <p className="text-[10px] text-muted-foreground truncate">
              Scrollback from last quit. Shell process is gone — respawn to type again. Login state
              (mysql/SSH) is not restored.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRespawn()}
            disabled={isRespawning}
            className={cn(
              'flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-md border border-border/70',
              'bg-muted/50 text-[11px] font-medium text-foreground backdrop-blur-sm',
              'hover:bg-muted/80 hover:text-foreground cursor-pointer disabled:opacity-50'
            )}
          >
            <RefreshCw
              className={cn('size-3 text-muted-foreground', isRespawning && 'animate-spin')}
            />
            Respawn shell
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0 w-full p-3 overflow-hidden relative">
        <div ref={containerRef} className="w-full h-full min-h-0" />
      </div>
    </div>
  )
}
