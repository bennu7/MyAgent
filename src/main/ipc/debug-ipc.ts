import { ipcMain } from 'electron'
import db from '../db'

export function registerDebugIpcHandlers(): void {
  ipcMain.handle('db:query', async (_, { sql, params }) => {
    try {
      if (sql.trim().toUpperCase().startsWith('SELECT')) {
        return db.prepare(sql).all(params || [])
      }
      return db.prepare(sql).run(params || [])
    } catch (error: unknown) {
      console.error('DB Error:', error)
      throw error
    }
  })
}
