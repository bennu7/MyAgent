import { ipcMain } from 'electron'
import db from './db'
import { getApiKey, saveApiKey } from './safe-storage'

export function registerIpcHandlers(): void {
  // DB Handlers
  ipcMain.handle('db:query', async (_, { sql, params }) => {
    try {
      if (sql.trim().toUpperCase().startsWith('SELECT')) {
        return db.prepare(sql).all(params || [])
      } else {
        return db.prepare(sql).run(params || [])
      }
    } catch (error: unknown) {
      console.error('DB Error:', error)
      throw error
    }
  })

  // Settings Handlers
  ipcMain.handle('settings:get-api-key', async () => {
    return getApiKey()
  })

  ipcMain.handle('settings:set-api-key', async (_, key) => {
    saveApiKey(key)
  })

  // Terminal Handlers (Placeholder for now)
  ipcMain.handle('terminal:spawn', async () => {
    return 'session-1'
  })

  ipcMain.handle('terminal:list', async () => {
    return []
  })

  // Agent Handlers (Placeholder for now)
  ipcMain.handle('agent:execute', async (_, { agentId, prompt }) => {
    console.log(`Executing agent ${agentId} with prompt: ${prompt}`)
    return { success: true }
  })

  ipcMain.handle('agent:stop', async (_, agentId) => {
    console.log(`Stopping agent ${agentId}`)
  })
}
