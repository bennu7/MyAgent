import { ipcMain } from 'electron'
import { agentRuntime } from '../agent'
import { permissionManager } from '../agent/permission-manager'
import db from '../db'

export function registerAgentIpcHandlers(): void {
  ipcMain.handle(
    'agent:execute',
    async (event, { agentId, prompt, model, projectId, messageId, sessionId, maxSteps }) => {
      try {
        return await agentRuntime.execute(event, {
          agentId,
          prompt,
          model,
          projectId,
          messageId,
          sessionId,
          maxSteps
        })
      } catch (err: any) {
        console.error('Failed to execute agent:', err)
        throw err
      }
    }
  )

  ipcMain.handle('agent:stop', async (_, messageId) => {
    try {
      const stopped = agentRuntime.stop(messageId)
      if (stopped) {
        return { success: true }
      }
      return { success: false, error: 'Execution not found' }
    } catch (err: any) {
      console.error('Failed to stop agent:', err)
      throw err
    }
  })

  ipcMain.handle('permission:resolve', async (_, { id, approved, alwaysAllow }) => {
    try {
      const resolved = permissionManager.resolve(id, approved, alwaysAllow)
      if (resolved) {
        return { success: true }
      }
      return { success: false, error: 'Permission request not found or already resolved' }
    } catch (err: any) {
      console.error('Failed to resolve permission:', err)
      throw err
    }
  })

  ipcMain.handle('agent:get-agents', async () => {
    try {
      return db.prepare('SELECT id, name, role, safety_mode, permissions FROM agents').all()
    } catch (err: any) {
      console.error('Failed to get agents:', err)
      throw err
    }
  })

  ipcMain.handle('agent:update-safety-mode', async (_, { agentId, safetyMode }) => {
    try {
      db.prepare('UPDATE agents SET safety_mode = ? WHERE id = ?').run(safetyMode, agentId)
      return { success: true }
    } catch (err: any) {
      console.error('Failed to update agent safety mode:', err)
      throw err
    }
  })
}
