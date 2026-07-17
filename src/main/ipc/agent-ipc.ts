import { ipcMain } from 'electron'
import { agentRuntime, permissionManager, resolveSearchReadQuota } from '../agent'
import db from '../db'

export function registerAgentIpcHandlers(): void {
  ipcMain.handle(
    'agent:execute',
    async (
      event,
      {
        agentId,
        prompt,
        model,
        projectId,
        messageId,
        sessionId,
        terminalSessionId,
        maxSteps,
        images
      }
    ) => {
      try {
        if (images && images.length > 0) {
          console.log(
            `[MULTIMODAL_FLOW] IPC handler "agent:execute" received ${images.length} image(s) for Agent "${agentId}" (Model: "${model || 'default'}")`
          )
          images.forEach((img: any, idx: number) => {
            console.log(
              `  - Image #${idx + 1}: Name="${img.fileName || 'N/A'}", MimeType="${img.mimeType}", Base64 Length=${img.data?.length || 0}`
            )
          })
        }
        return await agentRuntime.execute(event, {
          agentId,
          prompt,
          model,
          projectId,
          messageId,
          sessionId,
          terminalSessionId,
          maxSteps,
          images
        })
      } catch (err: any) {
        console.error('Failed to execute agent:', err)
        throw err
      }
    }
  )

  ipcMain.handle('agent:classify-task', async (_, { prompt }) => {
    try {
      const quotaResolution = resolveSearchReadQuota({ prompt, maxSteps: 50 })
      return {
        success: true,
        taskType: quotaResolution.taskType,
        recommendedTier: quotaResolution.recommendedTier,
        reason: quotaResolution.reason
      }
    } catch (err: any) {
      console.error('Failed to classify task:', err)
      throw err
    }
  })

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
