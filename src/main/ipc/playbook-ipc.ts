import { ipcMain } from 'electron'
import { playbookService } from '../services/playbook-service'

export function registerPlaybookIpcHandlers(): void {
  ipcMain.handle('playbook:list', async (_, { projectId }: { projectId: string }) => {
    if (!projectId) {
      return { success: false, playbooks: [], errors: [{ message: 'projectId is required' }] }
    }
    try {
      const { playbooks, errors } = playbookService.listForProjectId(projectId)
      return { success: true, playbooks, errors: errors.length ? errors : undefined }
    } catch (err) {
      console.error('playbook:list failed:', err)
      return {
        success: false,
        playbooks: [],
        errors: [{ message: err instanceof Error ? err.message : String(err) }]
      }
    }
  })

  ipcMain.handle(
    'playbook:match-prompt',
    async (
      _,
      {
        projectId,
        playbookId,
        terminalSessionId
      }: { projectId: string; playbookId: string; terminalSessionId?: string | null }
    ) => {
      if (!projectId || !playbookId) {
        return {
          success: false,
          playbookId: playbookId || '',
          matched: false,
          error: 'projectId and playbookId are required'
        }
      }
      try {
        const result = playbookService.matchPrompt({
          projectId,
          playbookId,
          terminalSessionId
        })
        return {
          success: true,
          playbookId,
          matched: result.matched,
          currentPrompt: result.currentPrompt,
          message: result.message
        }
      } catch (err) {
        return {
          success: false,
          playbookId,
          matched: false,
          error: err instanceof Error ? err.message : String(err)
        }
      }
    }
  )
}
