import { ipcMain } from 'electron'
import db from '../db'

export function registerToolCallIpcHandlers(): void {
  ipcMain.handle('tool-call:save', async (_, data) => {
    try {
      db.prepare(
        `INSERT INTO tool_calls (id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, duration_ms, result_size_bytes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        data.id,
        data.conversationId,
        data.projectId,
        data.agentId,
        data.step,
        data.toolName,
        JSON.stringify(data.toolArgs),
        data.toolResult ? JSON.stringify(data.toolResult) : null,
        data.status,
        data.durationMs ?? null,
        data.resultSizeBytes ?? null
      )
      return { success: true }
    } catch (error: unknown) {
      console.error('Tool call save error:', error)
      throw error
    }
  })

  ipcMain.handle('tool-call:list', async (_, { conversationId }) => {
    try {
      const toolCalls = db
        .prepare(
          `SELECT id, conversation_id, project_id, agent_id, step, tool_name, tool_args, tool_result, status, duration_ms, result_size_bytes, created_at
           FROM tool_calls WHERE conversation_id = ? ORDER BY step ASC`
        )
        .all(conversationId) as any[]

      return toolCalls.map((tc) => ({
        ...tc,
        tool_args: JSON.parse(tc.tool_args),
        tool_result: tc.tool_result ? JSON.parse(tc.tool_result) : null
      }))
    } catch (error: unknown) {
      console.error('Tool call list error:', error)
      throw error
    }
  })
}
