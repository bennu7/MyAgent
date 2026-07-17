import { useRef, useEffect } from 'react'
import type { Message, ToolCall, ImageAttachment, ContentPart } from '../../types/chat'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useSettingsStore } from '../../stores/settings-store'
import { useAgentStore } from '../../stores/agent-store'
import { useProjectStore } from '../../stores/project-store'
import { useAgentAbort } from './useAgentAbort'
import { useAgentStreaming } from './useAgentStreaming'

interface AgentExecutionOptions {
  /** Callbacks from sibling hooks that are not in the store */
  setLiveToolCalls: (sessionId: string, assistantMsgId: string, toolCalls: ToolCall[]) => void
  replacePersistedToolCalls: (
    sessionId: string,
    tempId: string,
    persistedId: string,
    toolCalls: ToolCall[]
  ) => void
  onOpenSettings: () => void
  refreshTokenBase?: () => void
  /**
   * Right-dock terminal for the active project. Used as fallback binding so the
   * agent writes to the PTY the user is looking at (not a random first-active).
   */
  embeddedTerminalSessionId?: string | null
}

/**
 * Orchestrates agent execution lifecycle: send, stream, abort.
 *
 * Reads activeAgent, activeProject, selectedModel, providers, and store
 * actions directly via Zustand selectors. Only cross-hook callbacks remain
 * as explicit parameters.
 */
export function useAgentExecution({
  setLiveToolCalls,
  replacePersistedToolCalls,
  onOpenSettings,
  refreshTokenBase,
  embeddedTerminalSessionId = null
}: AgentExecutionOptions) {
  const activeAgent = useAgentStore((s) => s.activeAgent)
  const activeProject = useProjectStore((s) => s.activeProject)
  const activeSessionId = useChatSessionStore((s) => s.activeSessionId)
  const selectedModel = useSettingsStore((s) => s.selectedModel)
  const providers = useSettingsStore((s) => s.providers)
  const markModelAsCongested = useSettingsStore((s) => s.markModelAsCongested)
  const runningSessionIds = useChatSessionStore((s) => s.runningSessionIds)
  const compressingSessionIds = useChatSessionStore((s) => s.compressingSessionIds)
  const setSessionRunning = useChatSessionStore((s) => s.setSessionRunning)
  const updateSessionMessages = useChatSessionStore((s) => s.updateSessionMessages)
  const queuedMessagesBySession = useChatSessionStore((s) => s.queuedMessagesBySession)
  const setQueuedMessage = useChatSessionStore((s) => s.setQueuedMessage)
  const consumeQueuedMessage = useChatSessionStore((s) => s.consumeQueuedMessage)

  const isLoading = activeSessionId ? !!runningSessionIds[activeSessionId] : false
  const isCompressingContext = activeSessionId ? !!compressingSessionIds[activeSessionId] : false

  const activeAssistantMsgIdsRef = useRef<Record<string, string>>({})
  const currentExecutionMessageIdsRef = useRef<Record<string, string>>({})
  const responseStartedTimesRef = useRef<Record<string, number>>({})
  const toolCallsRef = useRef<Record<string, Record<string, ToolCall>>>({})

  // 1. Hook composition for streaming listeners
  useAgentStreaming({
    currentExecutionMessageIdsRef,
    activeAssistantMsgIdsRef,
    responseStartedTimesRef,
    toolCallsRef,
    setLiveToolCalls,
    replacePersistedToolCalls,
    refreshTokenBase
  })

  // 2. Hook composition for abort handling
  const { handleCancel: originalCancel } = useAgentAbort({
    currentExecutionMessageIdsRef,
    activeAssistantMsgIdsRef,
    responseStartedTimesRef,
    toolCallsRef
  })

  const handleCancel = () => {
    if (activeSessionId) {
      setQueuedMessage(activeSessionId, undefined)
    }
    originalCancel()
  }

  const handleSend = async (
    inputVal: string,
    clearInput: () => void,
    attachments?: ImageAttachment[]
  ): Promise<void> => {
    const trimmedInput = inputVal.trim()
    const hasAttachments = attachments && attachments.length > 0

    // Intercept: If session is currently running, queue the message (Queue size = 1)
    if (isLoading && activeSessionId) {
      const currentQueue = queuedMessagesBySession[activeSessionId]
      if (!currentQueue && (trimmedInput || hasAttachments)) {
        setQueuedMessage(activeSessionId, {
          content: trimmedInput,
          attachments: attachments || []
        })
        clearInput()
      }
      return
    }

    if (
      (!trimmedInput && !hasAttachments) ||
      isLoading ||
      !activeSessionId ||
      currentExecutionMessageIdsRef.current[activeSessionId]
    ) {
      return
    }

    const hasApiKey = Object.values(providers).some((p: any) => p.apiKey)
    if (!hasApiKey) {
      onOpenSettings()
      return
    }

    // Auto-rename session title if it is "New Chat"
    const currentSession = useChatSessionStore
      .getState()
      .sessions.find((s) => s.id === activeSessionId)
    if (currentSession && currentSession.title === 'New Chat') {
      const firstMessage = trimmedInput || 'Sent image'
      const rawTitle =
        firstMessage.length > 50 ? firstMessage.substring(0, 50) + '...' : firstMessage
      const cleanTitle = rawTitle.replace(/\r?\n|\r/g, ' ')
      useChatSessionStore.getState().renameSession(activeSessionId, cleanTitle)
    }

    const contentParts: ContentPart[] = []
    if (trimmedInput) {
      contentParts.push({ type: 'text', text: trimmedInput })
    }
    if (attachments && attachments.length > 0) {
      for (const att of attachments) {
        contentParts.push({
          type: 'image',
          mimeType: att.mimeType,
          data: att.dataUrl,
          fileName: att.name
        })
      }
    }

    const userMsg: Message = {
      id: crypto.randomUUID(),
      role: 'user',
      content: trimmedInput,
      timestamp: new Date(),
      contentParts,
      attachments
    }
    updateSessionMessages(activeSessionId, (prev) => [...prev, userMsg])
    clearInput()
    setSessionRunning(activeSessionId, true)

    currentExecutionMessageIdsRef.current[activeSessionId] = userMsg.id
    responseStartedTimesRef.current[activeSessionId] = Date.now()

    // Create assistant message placeholder for streaming
    const assistantMsgId = crypto.randomUUID()
    activeAssistantMsgIdsRef.current[activeSessionId] = assistantMsgId

    const assistantMsg: Message = {
      id: assistantMsgId,
      tempId: assistantMsgId,
      role: 'assistant',
      content: '',
      agentName: activeAgent?.name || 'Executor',
      timestamp: new Date()
    }
    updateSessionMessages(activeSessionId, (prev) => [...prev, assistantMsg])

    const clearExecutionRefs = (): void => {
      delete currentExecutionMessageIdsRef.current[activeSessionId]
      delete activeAssistantMsgIdsRef.current[activeSessionId]
      delete responseStartedTimesRef.current[activeSessionId]
      delete toolCallsRef.current[activeSessionId]
    }

    try {
      const agentId = activeAgent?.id || 'executor-agent'

      // Initialize tool calls ref for this session
      toolCallsRef.current[activeSessionId] = {}

      // Format images for IPC execute parameter
      const ipcImages = attachments?.map((att) => {
        const base64Data = att.dataUrl.split(',')[1] || att.dataUrl
        return {
          mimeType: att.mimeType,
          data: base64Data,
          fileName: att.name
        }
      })

      // Phase 13: chat bind first, then the dock terminal the user is viewing.
      // Without this, concurrent chats fall back to first_active and pile onto one PTY.
      const chatBound =
        useChatSessionStore.getState().sessions.find((s) => s.id === activeSessionId)
          ?.bound_terminal_session_id ?? null
      const terminalSessionId = chatBound || embeddedTerminalSessionId || undefined

      // Execute agent
      await window.api.agent.execute(agentId, userMsg.content, selectedModel, {
        projectId: activeProject?.id,
        messageId: userMsg.id,
        sessionId: activeSessionId,
        terminalSessionId,
        images: ipcImages
      })
    } catch (err) {
      setSessionRunning(activeSessionId, false)
      const errMsg = err instanceof Error ? err.message : 'Unknown error'

      // Ignore user-initiated cancellation errors
      if (
        errMsg.toLowerCase().includes('cancelled by user') ||
        errMsg.toLowerCase().includes('cancelled')
      ) {
        const sessionToolCalls = toolCallsRef.current[activeSessionId]
        const hasToolCalls = sessionToolCalls && Object.keys(sessionToolCalls).length > 0
        const assistantMsg = useChatSessionStore
          .getState()
          .messagesBySession[activeSessionId]?.find((msg) => msg.id === assistantMsgId)
        const hasContent = assistantMsg?.content?.trim() || assistantMsg?.reasoning?.trim()
        const hasActivity = hasToolCalls || hasContent

        if (!hasActivity) {
          // Remove placeholder and exit early
          updateSessionMessages(activeSessionId, (prev) =>
            prev.filter((msg) => msg.id !== assistantMsgId)
          )
        }
        clearExecutionRefs()
        return
      }

      if (
        errMsg.includes('429') ||
        errMsg.toLowerCase().includes('rate-limit') ||
        errMsg.toLowerCase().includes('rate-limited') ||
        errMsg.toLowerCase().includes('temporarily rate-limited') ||
        errMsg.toLowerCase().includes('quota') ||
        errMsg.toLowerCase().includes('resource_exhausted')
      ) {
        markModelAsCongested(selectedModel, errMsg)
        // Remove placeholder and exit early since RateLimitBanner is displayed
        updateSessionMessages(activeSessionId, (prev) =>
          prev.filter((msg) => msg.id !== assistantMsgId)
        )
        clearExecutionRefs()
        return
      }

      // Remove placeholder and add error message
      updateSessionMessages(activeSessionId, (prev) =>
        prev.filter((msg) => msg.id !== assistantMsgId)
      )
      const errorMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: `Error: ${errMsg}`,
        agentName: 'System',
        timestamp: new Date()
      }
      updateSessionMessages(activeSessionId, (prev) => [...prev, errorMsg])

      // Persist error message to SQLite so it survives app restart
      if (activeProject?.id && activeAgent?.id && activeSessionId) {
        window.api.conversation
          .save({
            id: errorMsg.id,
            sessionId: activeSessionId,
            projectId: activeProject.id,
            agentId: activeAgent.id,
            role: 'assistant',
            content: errorMsg.content
          })
          .catch((saveErr) => {
            console.error('Failed to save error response to SQLite:', saveErr)
          })
      }
      clearExecutionRefs()
    }
  }

  // Auto-trigger next queued message when AI finishes naturally
  useEffect(() => {
    if (!isLoading && activeSessionId) {
      const queued = consumeQueuedMessage(activeSessionId)
      if (queued) {
        handleSend(queued.content, () => {}, queued.attachments)
      }
    }
  }, [isLoading, activeSessionId, consumeQueuedMessage])

  // Trigger-on-switch when returning to a session with completed AI response but pending queue
  useEffect(() => {
    if (activeSessionId) {
      const isSessionRunning = !!runningSessionIds[activeSessionId]
      if (!isSessionRunning) {
        const queued = consumeQueuedMessage(activeSessionId)
        if (queued) {
          handleSend(queued.content, () => {}, queued.attachments)
        }
      }
    }
  }, [activeSessionId, runningSessionIds, consumeQueuedMessage])

  return {
    isLoading,
    isCompressingContext,
    handleSend,
    handleCancel
  }
}
export default useAgentExecution
