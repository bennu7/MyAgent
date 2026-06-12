import { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react'
import { PanelImperativeHandle } from 'react-resizable-panels'
import {
  clampPanelWidth,
  TERMINAL_DEFAULT_PX,
  TERMINAL_MAX_PX,
  TERMINAL_MIN_PX
} from '../../lib/panel-layout-defaults'

interface Project {
  id: string
  path: string
  name?: string
}

interface UseChatPanelResizeProps {
  activeProject: Project | null
}

export function useChatPanelResize({ activeProject }: UseChatPanelResizeProps) {
  const [showRightTerminal, setShowRightTerminal] = useState(false)
  const [embeddedSessionId, setEmbeddedSessionId] = useState<string | null>(null)
  const [showSelectModal, setShowSelectModal] = useState(false)
  const [activeSessionsForSelect, setActiveSessionsForSelect] = useState<any[]>([])

  const terminalPanelRef = useRef<PanelImperativeHandle>(null)
  const lastTerminalWidthRef = useRef(TERMINAL_DEFAULT_PX)

  const getTerminalOpenWidthPx = useCallback(() => {
    const width =
      lastTerminalWidthRef.current >= TERMINAL_MIN_PX
        ? lastTerminalWidthRef.current
        : TERMINAL_DEFAULT_PX
    return clampPanelWidth(width, TERMINAL_MIN_PX, TERMINAL_MAX_PX)
  }, [])

  const closeTerminalPanel = useCallback(() => {
    const panel = terminalPanelRef.current
    if (panel) {
      const width = panel.getSize().inPixels
      if (width >= TERMINAL_MIN_PX) {
        lastTerminalWidthRef.current = width
      }
      if (!panel.isCollapsed()) {
        panel.collapse()
      }
    }
    setShowRightTerminal(false)
    setEmbeddedSessionId(null)
  }, [])

  const openTerminalPanel = useCallback(() => {
    const panel = terminalPanelRef.current
    if (!panel) return

    panel.expand()
    const target = getTerminalOpenWidthPx()
    if (Math.abs(panel.getSize().inPixels - target) >= 1) {
      panel.resize(target)
    }
  }, [getTerminalOpenWidthPx])

  // Close sidebar terminal when project changes to avoid invalid project context
  useEffect(() => {
    terminalPanelRef.current?.collapse()
    setShowRightTerminal(false)
    setEmbeddedSessionId(null)
    lastTerminalWidthRef.current = TERMINAL_DEFAULT_PX
  }, [activeProject?.id])

  useLayoutEffect(() => {
    if (showRightTerminal && embeddedSessionId) {
      void openTerminalPanel()
    }
  }, [showRightTerminal, embeddedSessionId, openTerminalPanel])

  useLayoutEffect(() => {
    if (!showRightTerminal) {
      terminalPanelRef.current?.collapse()
    }
  }, [])

  const handleToggleTerminal = useCallback(async () => {
    if (showRightTerminal) {
      closeTerminalPanel()
      return
    }

    if (!activeProject?.id) return

    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')

      if (activeSessions.length === 0) {
        // Spawn session automatically
        const newSession = await window.api.terminal.spawn({
          projectId: activeProject.id,
          cwd: activeProject.path
        })
        setEmbeddedSessionId(newSession.id)
        const updatedList = await window.api.terminal.list(activeProject.id)
        setActiveSessionsForSelect(updatedList.filter((s) => s.status === 'active'))
        setShowRightTerminal(true)
      } else if (activeSessions.length === 1) {
        // Exactly 1 active -> show it
        setEmbeddedSessionId(activeSessions[0].id)
        setActiveSessionsForSelect(activeSessions)
        setShowRightTerminal(true)
      } else {
        // More than 1 active -> open selection dialog
        setActiveSessionsForSelect(activeSessions)
        setShowSelectModal(true)
      }
    } catch (err) {
      console.error('Failed to toggle terminal sidebar:', err)
    }
  }, [showRightTerminal, activeProject?.id, activeProject?.path, closeTerminalPanel])

  const openSelectionFromSidebar = async () => {
    if (!activeProject?.id) return
    try {
      const list = await window.api.terminal.list(activeProject.id)
      const activeSessions = list.filter((s) => s.status === 'active')
      setActiveSessionsForSelect(activeSessions)
      setShowSelectModal(true)
    } catch (err) {
      console.error('Failed to open selection from sidebar:', err)
    }
  }

  const handleSelectSession = (sessionId: string) => {
    setEmbeddedSessionId(sessionId)
    setShowRightTerminal(true)
    setShowSelectModal(false)
  }

  const handleCreateNewSessionFromModal = async () => {
    if (!activeProject?.id) return
    try {
      const newSession = await window.api.terminal.spawn({
        projectId: activeProject.id,
        cwd: activeProject.path
      })
      setEmbeddedSessionId(newSession.id)
      const list = await window.api.terminal.list(activeProject.id)
      setActiveSessionsForSelect(list.filter((s) => s.status === 'active'))
      setShowRightTerminal(true)
      setShowSelectModal(false)
    } catch (err) {
      console.error('Failed to spawn new session from modal:', err)
    }
  }

  const handleCloseSidebar = () => {
    closeTerminalPanel()
  }

  return {
    showRightTerminal,
    setShowRightTerminal,
    embeddedSessionId,
    setEmbeddedSessionId,
    showSelectModal,
    setShowSelectModal,
    activeSessionsForSelect,
    setActiveSessionsForSelect,
    terminalPanelRef,
    handleToggleTerminal,
    openSelectionFromSidebar,
    handleSelectSession,
    handleCreateNewSessionFromModal,
    handleCloseSidebar
  }
}
