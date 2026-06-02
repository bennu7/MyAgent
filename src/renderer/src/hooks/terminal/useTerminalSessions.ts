import { useState, useEffect, useCallback } from 'react'
import type { TerminalTab } from '../../types/terminal'

export function useTerminalSessions(projectId: string | undefined) {
  const [sessions, setSessions] = useState<TerminalTab[]>([])
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const loadSessions = useCallback(async () => {
    if (!projectId) {
      setSessions([])
      setActiveSessionId(null)
      return
    }
    setLoading(true)
    try {
      const list = await window.api.terminal.list(projectId)
      const tabs: TerminalTab[] = list.map((s) => ({
        id: s.id,
        title: s.title || `Session (${s.shell.split('/').pop()})`,
        status: s.status,
        cwd: s.cwd
      }))
      setSessions(tabs)

      // Set first active session if none is selected
      const active = tabs.find((t) => t.status === 'active')
      if (active && !activeSessionId) {
        setActiveSessionId(active.id)
      } else if (tabs.length > 0 && !activeSessionId) {
        setActiveSessionId(tabs[0].id)
      }
    } catch (err) {
      console.error('Failed to load terminal sessions:', err)
      alert(
        'Failed to load terminal sessions: ' + (err instanceof Error ? err.message : String(err))
      )
    } finally {
      setLoading(false)
    }
  }, [projectId, activeSessionId])

  // Load on mount and when project changes
  useEffect(() => {
    loadSessions()
  }, [projectId])

  const spawnSession = async (cwd?: string) => {
    if (!projectId) return null
    try {
      const newSession = await window.api.terminal.spawn({
        projectId,
        cwd
      })
      await loadSessions()
      setActiveSessionId(newSession.id)
      return newSession.id
    } catch (err) {
      console.error('Failed to spawn new session:', err)
      alert(
        'Failed to create new terminal session: ' +
          (err instanceof Error ? err.message : String(err))
      )
      return null
    }
  }

  const killSession = async (sessionId: string) => {
    try {
      await window.api.terminal.kill(sessionId)
      await loadSessions()
      if (activeSessionId === sessionId) {
        // Find next active
        const remaining = sessions.filter((s) => s.id !== sessionId)
        const nextActive = remaining.find((s) => s.status === 'active') || remaining[0]
        setActiveSessionId(nextActive ? nextActive.id : null)
      }
    } catch (err) {
      console.error(`Failed to kill session ${sessionId}:`, err)
    }
  }

  const renameSession = async (sessionId: string, title: string) => {
    try {
      await window.api.terminal.rename(sessionId, title)
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, title } : s)))
    } catch (err) {
      console.error(`Failed to rename session ${sessionId}:`, err)
    }
  }

  return {
    sessions,
    activeSessionId,
    setActiveSessionId,
    spawnSession,
    killSession,
    renameSession,
    refreshSessions: loadSessions,
    loading
  }
}
