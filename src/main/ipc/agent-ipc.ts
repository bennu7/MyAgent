import { ipcMain } from 'electron'
import { agentRuntime } from '../agent/agent-runtime'
import { approvalManager } from '../agent/approval-manager'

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

  ipcMain.handle('approval:resolve', async (_, { id, approved, alwaysAllow }) => {
    try {
      const resolved = approvalManager.resolve(id, approved, alwaysAllow)
      if (resolved) {
        return { success: true }
      }
      return { success: false, error: 'Approval request not found or already resolved' }
    } catch (err: any) {
      console.error('Failed to resolve approval:', err)
      throw err
    }
  })
}
