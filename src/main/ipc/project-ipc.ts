import { ipcMain, dialog } from 'electron'
import { projectService } from '../services/project-service'
import { terminalManager } from '../terminal/terminal-manager'

export function registerProjectIpcHandlers(): void {
  ipcMain.handle('project:list', async () => projectService.list())

  ipcMain.handle('project:create', async (_, { id, name, path }) =>
    projectService.create(id, name, path)
  )

  ipcMain.handle('project:delete', async (_, id) => {
    for (const session of terminalManager.list(id)) {
      try {
        terminalManager.kill(session.id)
      } catch (err) {
        console.error(`Failed to end terminal session ${session.id} before project delete:`, err)
      }
    }
    projectService.delete(id)
    return { success: true }
  })

  ipcMain.handle('dialog:open-directory', async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory'],
      title: 'Pilih folder project'
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
}
