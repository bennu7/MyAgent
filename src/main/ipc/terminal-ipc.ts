import { ipcMain } from 'electron'
import { terminalManager } from '../terminal/terminal-manager'

export function registerTerminalIpcHandlers(): void {
  ipcMain.handle('terminal:spawn', async (event, request) => {
    try {
      return terminalManager.spawn(request, event.sender)
    } catch (err: unknown) {
      console.error('Failed to spawn PTY session:', err)
      throw err
    }
  })

  ipcMain.handle('terminal:list', async (_, { projectId } = {}) => {
    return terminalManager.list(projectId)
  })

  ipcMain.handle('terminal:attach', async (event, { sessionId }) => {
    return terminalManager.attach(sessionId, event.sender)
  })

  ipcMain.on('terminal:write', (_, { sessionId, data }) => {
    try {
      terminalManager.write(sessionId, data)
    } catch (err) {
      console.error(`Failed to write to session ${sessionId}:`, err)
    }
  })

  ipcMain.on('terminal:resize', (_, { sessionId, cols, rows }) => {
    terminalManager.resize(sessionId, cols, rows)
  })

  ipcMain.handle('terminal:kill', async (_, { sessionId }) => {
    return terminalManager.kill(sessionId)
  })

  ipcMain.handle('terminal:rename', async (_, { sessionId, title }) => {
    try {
      terminalManager.rename(sessionId, title)
      return { success: true }
    } catch (err) {
      console.error(`Failed to rename terminal session ${sessionId}:`, err)
      throw err
    }
  })

  ipcMain.handle('terminal:read-output', async (_, { sessionId, lines }) => {
    return terminalManager.readOutput(sessionId, lines)
  })

  ipcMain.handle('terminal:get-scrollback', async (_, { sessionId }) => {
    return terminalManager.getScrollback(sessionId)
  })

  ipcMain.handle('terminal:respawn', async (event, { sessionId }) => {
    try {
      return terminalManager.respawn(sessionId, event.sender)
    } catch (err) {
      console.error(`Failed to respawn terminal session ${sessionId}:`, err)
      throw err
    }
  })
}
