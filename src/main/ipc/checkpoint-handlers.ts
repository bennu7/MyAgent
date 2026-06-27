import { ipcMain } from 'electron'
import { checkpointManager } from '../agent/checkpoint'

export function registerCheckpointHandlers(): void {
  // Get active checkpoint for conversation
  ipcMain.handle(
    'agent:checkpoint:get-active',
    async (_, identifiers: string | { conversationId: string; messageId?: string }) => {
      try {
        const conversationId =
          typeof identifiers === 'string' ? identifiers : identifiers.conversationId
        const messageId = typeof identifiers === 'string' ? undefined : identifiers.messageId
        const checkpoint = await checkpointManager.getLatestActiveCheckpoint(
          conversationId,
          messageId
        )

        if (!checkpoint) return null

        // Return summary for UI
        return {
          id: checkpoint.id,
          conversationId: checkpoint.conversationId,
          createdAt: checkpoint.createdAt,
          status: checkpoint.status,
          successCount: checkpoint.successCount,
          totalTools: checkpoint.totalTools,
          budgetUsedPercent: Math.round(
            (checkpoint.budgetUsed.toolCalls / checkpoint.budgetMax.toolCalls) * 100
          ),
          userPrompt: checkpoint.userPrompt,
          failureReason: checkpoint.failureReason
        }
      } catch (error) {
        console.error('Failed to get active checkpoint:', error)
        return null
      }
    }
  )

  // List checkpoints for conversation
  ipcMain.handle(
    'agent:checkpoint:list',
    async (_, identifiers: string | { conversationId: string; messageId?: string }) => {
      try {
        const conversationId =
          typeof identifiers === 'string' ? identifiers : identifiers.conversationId
        const messageId = typeof identifiers === 'string' ? undefined : identifiers.messageId
        return await checkpointManager.listCheckpoints(conversationId, undefined, messageId)
      } catch (error) {
        console.error('Failed to list checkpoints:', error)
        return []
      }
    }
  )

  // Discard checkpoint
  ipcMain.handle('agent:checkpoint:discard', async (_, checkpointId: string) => {
    try {
      await checkpointManager.updateCheckpointStatus(checkpointId, 'discarded')
      return { success: true }
    } catch (error) {
      console.error('Failed to discard checkpoint:', error)
      return { success: false, error: String(error) }
    }
  })

  // Cleanup stale checkpoints (run on app start)
  ipcMain.handle('agent:checkpoint:cleanup', async () => {
    try {
      const staleCount = await checkpointManager.markStaleCheckpoints()
      const deletedCount = await checkpointManager.cleanupOldCheckpoints(7)
      return { success: true, staleCount, deletedCount }
    } catch (error) {
      console.error('Failed to cleanup checkpoints:', error)
      return { success: false, error: String(error) }
    }
  })
}
