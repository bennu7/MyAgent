import { create } from 'zustand'
import type { Message, ToolCall, ImageAttachment } from '../types/chat'
import { useSettingsStore } from './settings-store'

export interface QueuedMessage {
  content: string
  attachments: ImageAttachment[]
}

export interface RateLimitState {
  model: string
  provider: string
  retryAfterMs: number
  timestamp: number
  checkpointId?: string
  toolsCompleted: number
  toolsPending: number
}

export interface ChatSession {
  id: string
  project_id: string
  title: string
  is_archived: number
  created_at: string
  updated_at: string
  archived_at?: string | null
  selected_model?: string | null
  /** Bound PTY session for agent terminal tools (Phase 13). */
  bound_terminal_session_id?: string | null
  /** Interactive playbook id (Phase 13 M3) — never holds credentials. */
  playbook_id?: string | null
}

interface ChatSessionState {
  /** List of chat sessions for the currently active project (legacy compatibility) */
  sessions: ChatSession[]
  /** Cache of loaded chat sessions mapped by their project ID */
  sessionsByProject: Record<string, ChatSession[]>
  /** Unique ID of the currently selected/active chat session */
  activeSessionId: string | null
  /** Indicates whether the active project's session list is fully loaded from SQLite */
  isLoaded: boolean
  /** Map of session IDs indicating if they are currently executing background agent tasks */
  runningSessionIds: Record<string, boolean>
  /** In-memory cache of messages for each chat session, indexed by session ID */
  messagesBySession: Record<string, Message[]>

  /** Per-session token usage from the last assistant response */
  lastTokenUsageBySession: Record<
    string,
    { inputTokens: number; outputTokens: number; cachedReadTokens?: number } | null
  >

  /** Map of session IDs currently undergoing conversation compression */
  compressingSessionIds: Record<string, boolean>

  /** Per-session tool call data keyed by assistant message ID */
  toolCallsBySession: Record<string, Record<string, ToolCall[]>>

  /** Map of session IDs to their currently queued prompt message */
  queuedMessagesBySession: Record<string, QueuedMessage | undefined>

  /** Map of session IDs indicating if they are currently rate limited by a provider */
  rateLimitStateBySession: Record<string, RateLimitState | null>

  /** Sets the rate limit state for a session */
  setRateLimitState: (sessionId: string, state: RateLimitState | null) => void

  /**
   * Loads all chat sessions for a project and sets it as the active project.
   * Ensures a default "New Chat" session is created if the project has no sessions.
   * Sets the activeSessionId to the first session (or preserves the current one if it exists).
   */
  loadSessions: (projectId: string) => Promise<void>

  /**
   * Fetches chat sessions for a specific project to populate the sessionsByProject cache.
   * Unlike loadSessions, this is purely read-only and does not switch activeSessionId.
   */
  loadSessionsForProject: (projectId: string) => Promise<void>

  /** Sets the active chat session ID */
  setActiveSessionId: (id: string | null) => void

  /**
   * Creates a new chat session for a project.
   * Automatically initializes the session with the active global model config.
   */
  createSession: (projectId: string, title?: string) => Promise<ChatSession>

  /**
   * Archives/deletes a chat session from SQLite.
   * Automatically provisions a new default session if no sessions remain for the project.
   */
  deleteSession: (id: string, projectId: string) => Promise<void>

  /** Optimistically updates the session title in the store and persists it in SQLite */
  renameSession: (id: string, title: string) => Promise<void>

  /** Sets the running state of a session during agent execution loops */
  setSessionRunning: (sessionId: string, running: boolean) => void

  /** Replaces the list of messages in memory for a specific session */
  setSessionMessages: (sessionId: string, messages: Message[]) => void

  /** Updates the message list for a session using a functional modifier */
  updateSessionMessages: (sessionId: string, updater: (prev: Message[]) => Message[]) => void

  /** Updates the active model configuration for a specific chat session */
  updateSessionModel: (id: string, model: string | null) => Promise<void>

  /** Binds (or clears) the terminal PTY used by agent tools for a chat session */
  updateBoundTerminal: (id: string, terminalSessionId: string | null) => Promise<void>

  /** Sets or clears the interactive playbook for a chat session */
  updatePlaybook: (id: string, playbookId: string | null) => Promise<void>

  /** Sets the token usage for a specific session's last assistant response */
  setLastTokenUsage: (
    sessionId: string,
    usage: { inputTokens: number; outputTokens: number; cachedReadTokens?: number } | null
  ) => void

  /** Marks a session as currently compressing or idle */
  setCompressingSession: (sessionId: string, isCompressing: boolean) => void

  /** Sets tool calls for a specific assistant message within a session */
  setToolCallsForSession: (sessionId: string, assistantMsgId: string, toolCalls: ToolCall[]) => void

  /** Replaces a temporary tool-call key with the persisted assistant message ID */
  replaceToolCallsKey: (
    sessionId: string,
    oldKey: string,
    newKey: string,
    toolCalls: ToolCall[]
  ) => void

  /** Sets or clears a queued prompt message for a specific session */
  setQueuedMessage: (sessionId: string, queued: QueuedMessage | undefined) => void

  /** Consumes (gets and immediately clears) the queued prompt message for a specific session */
  consumeQueuedMessage: (sessionId: string) => QueuedMessage | undefined
}

export const useChatSessionStore = create<ChatSessionState>((set, get) => ({
  sessions: [],
  sessionsByProject: {},
  activeSessionId: null,
  isLoaded: false,
  runningSessionIds: {},
  messagesBySession: {},
  lastTokenUsageBySession: {},
  compressingSessionIds: {},
  toolCallsBySession: {},
  queuedMessagesBySession: {},

  loadSessions: async (projectId: string) => {
    set({ isLoaded: false })
    let list = await window.api.chatSession.list(projectId)

    // Create a default "New Chat" session if the project has no sessions
    if (list.length === 0) {
      const defaultSession = await window.api.chatSession.create({ projectId, title: 'New Chat' })
      list = [defaultSession]
    }

    const currentActive = get().activeSessionId
    const activeExists = currentActive ? list.some((s) => s.id === currentActive) : false

    set((state) => ({
      sessions: list,
      sessionsByProject: {
        ...state.sessionsByProject,
        [projectId]: list
      },
      isLoaded: true,
      activeSessionId: activeExists ? currentActive : list[0].id
    }))
  },

  loadSessionsForProject: async (projectId: string) => {
    let list = await window.api.chatSession.list(projectId)

    if (list.length === 0) {
      const defaultSession = await window.api.chatSession.create({ projectId, title: 'New Chat' })
      list = [defaultSession]
    }

    set((state) => {
      const isCurrentActive =
        state.sessions.length > 0 && state.sessions[0].project_id === projectId
      return {
        sessionsByProject: {
          ...state.sessionsByProject,
          [projectId]: list
        },
        sessions: isCurrentActive ? list : state.sessions
      }
    })
  },

  setActiveSessionId: (id) => set({ activeSessionId: id }),

  createSession: async (projectId: string, title: string = 'New Chat') => {
    const defaultModel = useSettingsStore.getState().selectedModel
    const session = await window.api.chatSession.create({
      projectId,
      title,
      selectedModel: defaultModel
    })
    const list = await window.api.chatSession.list(projectId)
    set((state) => {
      const isCurrentActive =
        state.sessions.length > 0 && state.sessions[0].project_id === projectId
      return {
        sessionsByProject: {
          ...state.sessionsByProject,
          [projectId]: list
        },
        sessions: isCurrentActive ? list : state.sessions,
        activeSessionId: session.id
      }
    })
    return session
  },

  deleteSession: async (id: string, projectId: string) => {
    await window.api.chatSession.delete(id)
    let list = await window.api.chatSession.list(projectId)

    // Create a new session automatically if deletion leaves the list empty
    if (list.length === 0) {
      const defaultSession = await window.api.chatSession.create({ projectId, title: 'New Chat' })
      list = [defaultSession]
    }

    const currentActive = get().activeSessionId
    const nextActive = currentActive === id ? list[0].id : currentActive

    set((state) => {
      const isCurrentActive =
        state.sessions.length > 0 && state.sessions[0].project_id === projectId
      return {
        sessionsByProject: {
          ...state.sessionsByProject,
          [projectId]: list
        },
        sessions: isCurrentActive ? list : state.sessions,
        activeSessionId: nextActive
      }
    })
  },

  renameSession: async (id: string, title: string) => {
    let projectId = ''
    for (const [pId, list] of Object.entries(get().sessionsByProject)) {
      if (list.some((s) => s.id === id)) {
        projectId = pId
        break
      }
    }

    set((state) => {
      const updatedSessions = state.sessions.map((s) => (s.id === id ? { ...s, title } : s))
      const updatedByProject = { ...state.sessionsByProject }
      if (projectId && updatedByProject[projectId]) {
        updatedByProject[projectId] = updatedByProject[projectId].map((s) =>
          s.id === id ? { ...s, title } : s
        )
      }
      return {
        sessions: updatedSessions,
        sessionsByProject: updatedByProject
      }
    })
    await window.api.chatSession.rename(id, title)
  },

  setSessionRunning: (sessionId, running) => {
    set((state) => ({
      runningSessionIds: {
        ...state.runningSessionIds,
        [sessionId]: running
      }
    }))
  },

  setSessionMessages: (sessionId, messages) => {
    set((state) => ({
      messagesBySession: {
        ...state.messagesBySession,
        [sessionId]: messages
      }
    }))
  },

  updateSessionMessages: (sessionId, updater) => {
    set((state) => {
      const prevMessages = state.messagesBySession[sessionId] || []
      const updatedMessages = updater(prevMessages)
      return {
        messagesBySession: {
          ...state.messagesBySession,
          [sessionId]: updatedMessages
        }
      }
    })
  },

  updateSessionModel: async (id, model) => {
    let projectId = ''
    for (const [pId, list] of Object.entries(get().sessionsByProject)) {
      if (list.some((s) => s.id === id)) {
        projectId = pId
        break
      }
    }

    set((state) => {
      const updatedSessions = state.sessions.map((s) =>
        s.id === id ? { ...s, selected_model: model } : s
      )
      const updatedByProject = { ...state.sessionsByProject }
      if (projectId && updatedByProject[projectId]) {
        updatedByProject[projectId] = updatedByProject[projectId].map((s) =>
          s.id === id ? { ...s, selected_model: model } : s
        )
      }
      return {
        sessions: updatedSessions,
        sessionsByProject: updatedByProject
      }
    })
    await window.api.chatSession.updateModel(id, model)
  },

  updateBoundTerminal: async (id, terminalSessionId) => {
    let projectId = ''
    for (const [pId, list] of Object.entries(get().sessionsByProject)) {
      if (list.some((s) => s.id === id)) {
        projectId = pId
        break
      }
    }

    set((state) => {
      const patch = (s: ChatSession) =>
        s.id === id ? { ...s, bound_terminal_session_id: terminalSessionId } : s
      const updatedSessions = state.sessions.map(patch)
      const updatedByProject = { ...state.sessionsByProject }
      if (projectId && updatedByProject[projectId]) {
        updatedByProject[projectId] = updatedByProject[projectId].map(patch)
      }
      return {
        sessions: updatedSessions,
        sessionsByProject: updatedByProject
      }
    })
    await window.api.chatSession.updateBoundTerminal(id, terminalSessionId)
  },

  updatePlaybook: async (id, playbookId) => {
    let projectId = ''
    for (const [pId, list] of Object.entries(get().sessionsByProject)) {
      if (list.some((s) => s.id === id)) {
        projectId = pId
        break
      }
    }

    set((state) => {
      const patch = (s: ChatSession) => (s.id === id ? { ...s, playbook_id: playbookId } : s)
      const updatedSessions = state.sessions.map(patch)
      const updatedByProject = { ...state.sessionsByProject }
      if (projectId && updatedByProject[projectId]) {
        updatedByProject[projectId] = updatedByProject[projectId].map(patch)
      }
      return {
        sessions: updatedSessions,
        sessionsByProject: updatedByProject
      }
    })
    await window.api.chatSession.updatePlaybook(id, playbookId)
  },

  setLastTokenUsage: (sessionId, usage) => {
    set((state) => ({
      lastTokenUsageBySession: {
        ...state.lastTokenUsageBySession,
        [sessionId]: usage
      }
    }))
  },

  setCompressingSession: (sessionId, isCompressing) => {
    set((state) => ({
      compressingSessionIds: {
        ...state.compressingSessionIds,
        [sessionId]: isCompressing
      }
    }))
  },

  setToolCallsForSession: (sessionId, assistantMsgId, toolCalls) => {
    set((state) => ({
      toolCallsBySession: {
        ...state.toolCallsBySession,
        [sessionId]: {
          ...(state.toolCallsBySession[sessionId] || {}),
          [assistantMsgId]: toolCalls
        }
      }
    }))
  },

  replaceToolCallsKey: (sessionId, oldKey, newKey, toolCalls) => {
    set((state) => {
      const sessionCalls = { ...(state.toolCallsBySession[sessionId] || {}) }
      delete sessionCalls[oldKey]
      sessionCalls[newKey] = toolCalls
      return {
        toolCallsBySession: {
          ...state.toolCallsBySession,
          [sessionId]: sessionCalls
        }
      }
    })
  },

  setQueuedMessage: (sessionId, queued) => {
    set((state) => ({
      queuedMessagesBySession: {
        ...state.queuedMessagesBySession,
        [sessionId]: queued
      }
    }))
  },

  consumeQueuedMessage: (sessionId) => {
    const queued = get().queuedMessagesBySession[sessionId]
    if (queued) {
      set((state) => {
        const updated = { ...state.queuedMessagesBySession }
        delete updated[sessionId]
        return { queuedMessagesBySession: updated }
      })
    }
    return queued
  },

  rateLimitStateBySession: {},

  setRateLimitState: (sessionId, state) => {
    set((prev) => ({
      rateLimitStateBySession: {
        ...prev.rateLimitStateBySession,
        [sessionId]: state
      }
    }))
  }
}))
