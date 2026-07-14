import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import type { PanelImperativeHandle } from 'react-resizable-panels'
import {
  clampPanelWidth,
  RIGHT_DOCK_DEFAULT_PX,
  RIGHT_DOCK_MAX_PX,
  RIGHT_DOCK_MIN_PX
} from '../../lib/panel-layout-defaults'

interface WorkspaceProject {
  id: string
  path: string
  name?: string
}

type TerminalSessionRow = Awaited<ReturnType<typeof window.api.terminal.list>>[number]

interface UseWorkspaceLayoutInput {
  activeProject: WorkspaceProject | null
}

/**
 * Manages the app-level right workspace dock (terminal panel): collapse state,
 * session selection, and panel resize persistence.
 */
export function useWorkspaceLayout({ activeProject }: UseWorkspaceLayoutInput) {
  const [showRightDock, setShowRightDock] = useState(false)
  const [embeddedSessionId, setEmbeddedSessionId] = useState<string | null>(null)
  const [showSelectModal, setShowSelectModal] = useState(false)
  const [activeSessionsForSelect, setActiveSessionsForSelect] = useState<TerminalSessionRow[]>([])

  const rightDockPanelRef = useRef<PanelImperativeHandle>(null)
  const lastRightDockWidthRef = useRef(RIGHT_DOCK_DEFAULT_PX)

  const getRightDockOpenWidthPx = useCallback(() => {
    const width =
      lastRightDockWidthRef.current >= RIGHT_DOCK_MIN_PX
        ? lastRightDockWidthRef.current
        : RIGHT_DOCK_DEFAULT_PX
    return clampPanelWidth(width, RIGHT_DOCK_MIN_PX, RIGHT_DOCK_MAX_PX)
  }, [])

  const closeRightDock = useCallback(() => {
    const panel = rightDockPanelRef.current
    if (panel) {
      const width = panel.getSize().inPixels
      if (width >= RIGHT_DOCK_MIN_PX) {
        lastRightDockWidthRef.current = width
      }
      if (!panel.isCollapsed()) {
        panel.collapse()
      }
    }
    setShowRightDock(false)
    setEmbeddedSessionId(null)
  }, [])

  const openRightDock = useCallback(() => {
    const panel = rightDockPanelRef.current
    if (!panel) return

    panel.expand()
    const target = getRightDockOpenWidthPx()
    if (Math.abs(panel.getSize().inPixels - target) >= 1) {
      panel.resize(target)
    }
  }, [getRightDockOpenWidthPx])

  useEffect(() => {
    rightDockPanelRef.current?.collapse()
    setShowRightDock(false)
    setEmbeddedSessionId(null)
    lastRightDockWidthRef.current = RIGHT_DOCK_DEFAULT_PX
  }, [activeProject?.id])

  useLayoutEffect(() => {
    if (showRightDock && embeddedSessionId) {
      void openRightDock()
    }
  }, [showRightDock, embeddedSessionId, openRightDock])

  const toggleRightDock = useCallback(async () => {
    if (showRightDock) {
      closeRightDock()
      return
    }

    if (!activeProject?.id) return

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')

      if (activeSessions.length === 0) {
        const newSession = await window.api.terminal.spawn({
          projectId: activeProject.id,
          cwd: activeProject.path
        })
        setEmbeddedSessionId(newSession.id)
        const updatedList = await window.api.terminal.list(activeProject.id)
        setActiveSessionsForSelect(updatedList.filter((s) => s.status === 'active'))
        setShowRightDock(true)
      } else if (activeSessions.length === 1) {
        setEmbeddedSessionId(activeSessions[0].id)
        setActiveSessionsForSelect(activeSessions)
        setShowRightDock(true)
      } else {
        setActiveSessionsForSelect(activeSessions)
        setShowSelectModal(true)
      }
    } catch (err) {
      console.error('Failed to toggle right workspace dock:', err)
    }
  }, [showRightDock, activeProject?.id, activeProject?.path, closeRightDock])

  const openSessionPicker = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')
      setActiveSessionsForSelect(activeSessions)
      setShowSelectModal(true)
    } catch (err) {
      console.error('Failed to open terminal session picker:', err)
    }
  }, [activeProject?.id])

  const selectSession = useCallback((sessionId: string) => {
    setEmbeddedSessionId(sessionId)
    setShowRightDock(true)
    setShowSelectModal(false)
  }, [])

  const createSessionFromModal = useCallback(async () => {
    if (!activeProject?.id) return
    try {
      const newSession = await window.api.terminal.spawn({
        projectId: activeProject.id,
        cwd: activeProject.path
      })
      setEmbeddedSessionId(newSession.id)
      const list = await window.api.terminal.list(activeProject.id)
      setActiveSessionsForSelect(list.filter((s) => s.status === 'active'))
      setShowRightDock(true)
      setShowSelectModal(false)
    } catch (err) {
      console.error('Failed to spawn new session from modal:', err)
    }
  }, [activeProject?.id, activeProject?.path])

  const handleRightDockResize = useCallback((pixels: number) => {
    if (pixels >= RIGHT_DOCK_MIN_PX) {
      lastRightDockWidthRef.current = pixels
    }
  }, [])

  return {
    showRightDock,
    embeddedSessionId,
    showSelectModal,
    setShowSelectModal,
    activeSessionsForSelect,
    rightDockPanelRef,
    toggleRightDock,
    openSessionPicker,
    selectSession,
    createSessionFromModal,
    closeRightDock,
    handleRightDockResize
  }
}
