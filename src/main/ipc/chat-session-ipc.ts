import { ipcMain } from 'electron'
import { chatSessionService } from '../services/chat-session-service'

export function registerChatSessionIpcHandlers(): void {
  ipcMain.handle('chat-session:list', async (_, { projectId }) => {
    if (!projectId) return []
    return chatSessionService.listSessions(projectId)
  })

  ipcMain.handle('chat-session:create', async (_, { projectId, title, selectedModel }) => {
    if (!projectId) throw new Error('projectId is required')
    return chatSessionService.createSession(projectId, title, selectedModel)
  })

  ipcMain.handle('chat-session:delete', async (_, { id }) => {
    if (!id) throw new Error('sessionId is required')
    chatSessionService.archiveSession(id)
    return { success: true }
  })

  ipcMain.handle('chat-session:rename', async (_, { id, title }) => {
    if (!id) throw new Error('sessionId is required')
    chatSessionService.renameSession(id, title)
    return { success: true }
  })

  ipcMain.handle('chat-session:update-model', async (_, { id, model }) => {
    if (!id) throw new Error('sessionId is required')
    chatSessionService.updateSessionModel(id, model)
    return { success: true }
  })

  ipcMain.handle(
    'chat-session:update-bound-terminal',
    async (_, { id, terminalSessionId }: { id: string; terminalSessionId: string | null }) => {
      if (!id) throw new Error('sessionId is required')
      chatSessionService.updateBoundTerminal(id, terminalSessionId ?? null)
      return { success: true }
    }
  )

  ipcMain.handle(
    'chat-session:update-playbook',
    async (_, { id, playbookId }: { id: string; playbookId: string | null }) => {
      if (!id) throw new Error('sessionId is required')
      chatSessionService.updatePlaybook(id, playbookId ?? null)
      return { success: true }
    }
  )
}
