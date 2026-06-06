import { create } from 'zustand'
import { Message } from '../types/chat'
import { useSettingsStore } from './settings-store'

export interface ChatSession {
  id: string
  project_id: string
  title: string
  is_archived: number
  created_at: string
  updated_at: string
  archived_at?: string | null
  selected_model?: string | null
}

interface ChatSessionState {
  sessions: ChatSession[]
  activeSessionId: string | null
  isLoaded: boolean
  runningSessionIds: Record<string, boolean>
  messagesBySession: Record<string, Message[]>
  loadSessions: (projectId: string) => Promise<void>
  setActiveSessionId: (id: string | null) => void
  createSession: (projectId: string, title?: string) => Promise<ChatSession>
  deleteSession: (id: string, projectId: string) => Promise<void>
  renameSession: (id: string, title: string) => Promise<void>
  setSessionRunning: (sessionId: string, running: boolean) => void
  setSessionMessages: (sessionId: string, messages: Message[]) => void
  updateSessionMessages: (sessionId: string, updater: (prev: Message[]) => Message[]) => void
  updateSessionModel: (id: string, model: string | null) => Promise<void>
}

export const useChatSessionStore = create<ChatSessionState>((set, get) => ({
  sessions: [],
  activeSessionId: null,
  isLoaded: false,
  runningSessionIds: {},
  messagesBySession: {},

  loadSessions: async (projectId: string) => {
    set({ isLoaded: false })
    let list = await window.api.chatSession.list(projectId)

    // Jika tidak ada sesi sama sekali untuk project ini, buat sesi default baru "New Chat"
    if (list.length === 0) {
      const defaultSession = await window.api.chatSession.create({ projectId, title: 'New Chat' })
      list = [defaultSession]
    }

    const currentActive = get().activeSessionId
    const activeExists = currentActive ? list.some((s) => s.id === currentActive) : false

    set({
      sessions: list,
      isLoaded: true,
      activeSessionId: activeExists ? currentActive : list[0].id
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
    set({
      sessions: list,
      activeSessionId: session.id
    })
    return session
  },

  deleteSession: async (id: string, projectId: string) => {
    await window.api.chatSession.delete(id)
    let list = await window.api.chatSession.list(projectId)

    // Jika setelah dihapus jadi kosong, buat sesi baru secara otomatis
    if (list.length === 0) {
      const defaultSession = await window.api.chatSession.create({ projectId, title: 'New Chat' })
      list = [defaultSession]
    }

    const currentActive = get().activeSessionId
    const nextActive = currentActive === id ? list[0].id : currentActive

    set({
      sessions: list,
      activeSessionId: nextActive
    })
  },

  renameSession: async (id: string, title: string) => {
    // Optimistic UI update
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === id ? { ...s, title } : s))
    }))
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
    // Optimistic UI update
    set((state) => ({
      sessions: state.sessions.map((s) => (s.id === id ? { ...s, selected_model: model } : s))
    }))
    await window.api.chatSession.updateModel(id, model)
  }
}))
