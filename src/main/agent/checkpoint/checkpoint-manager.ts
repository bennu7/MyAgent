import { randomUUID } from 'crypto'
import db from '../../db'
import type { ToolExecutionCheckpoint, CheckpointSummary, BudgetSnapshot } from './types'

const CHECKPOINT_TTL_HOURS = 24

export class CheckpointManager {
  /**
   * Save execution checkpoint to database
   */
  async saveCheckpoint(checkpoint: Omit<ToolExecutionCheckpoint, 'id'>): Promise<string> {
    const id = `ckpt_${Date.now()}_${randomUUID().slice(0, 8)}`
    const expiredAt = new Date(Date.now() + CHECKPOINT_TTL_HOURS * 60 * 60 * 1000).toISOString()

    const stmt = db.prepare(`
      INSERT INTO tool_execution_checkpoints (
        id, conversation_id, message_id, step_index,
        created_at, expired_at, status,
        user_prompt, current_model, project_root,
        executed_tools, pending_tools, failed_tool,
        budget_used, budget_max,
        total_tools, success_count, failure_reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    stmt.run(
      id,
      checkpoint.conversationId,
      checkpoint.messageId,
      checkpoint.stepIndex,
      checkpoint.createdAt,
      expiredAt,
      checkpoint.status,
      checkpoint.userPrompt,
      checkpoint.currentModel,
      checkpoint.projectRoot || null,
      JSON.stringify(checkpoint.executedTools),
      JSON.stringify(checkpoint.pendingTools),
      checkpoint.failedTool ? JSON.stringify(checkpoint.failedTool) : null,
      JSON.stringify(checkpoint.budgetUsed),
      JSON.stringify(checkpoint.budgetMax),
      checkpoint.totalTools,
      checkpoint.successCount,
      checkpoint.failureReason || null
    )

    return id
  }

  /**
   * Load checkpoint by ID
   */
  async loadCheckpoint(id: string): Promise<ToolExecutionCheckpoint | null> {
    const stmt = db.prepare(`
      SELECT * FROM tool_execution_checkpoints WHERE id = ?
    `)

    const row = stmt.get(id) as any

    if (!row) return null

    return this.hydrateCheckpoint(row)
  }

  /**
   * List checkpoints for a conversation
   */
  async listCheckpoints(
    conversationId: string,
    status?: ToolExecutionCheckpoint['status'],
    messageId?: string
  ): Promise<CheckpointSummary[]> {
    let query = `
      SELECT id, conversation_id, created_at, status,
             success_count, total_tools, budget_used, user_prompt
      FROM tool_execution_checkpoints
      WHERE (conversation_id = ?${messageId ? ' OR conversation_id = ? OR message_id = ?' : ''})
    `

    const params: any[] = messageId ? [conversationId, messageId, messageId] : [conversationId]

    if (status) {
      query += ` AND status = ?`
      params.push(status)
    }

    query += ` ORDER BY created_at DESC LIMIT 10`

    const stmt = db.prepare(query)
    const rows = stmt.all(...params) as any[]

    return rows.map((row) => {
      const budgetUsed = JSON.parse(row.budget_used) as BudgetSnapshot
      const budgetUsedPercent = Math.round(
        (budgetUsed.toolCalls / 50) * 100 // Assume max 50 tool calls
      )

      return {
        id: row.id,
        conversationId: row.conversation_id,
        createdAt: row.created_at,
        status: row.status,
        successCount: row.success_count,
        totalTools: row.total_tools,
        budgetUsedPercent,
        userPrompt: row.user_prompt.slice(0, 100) // Truncate for summary
      }
    })
  }

  /**
   * Get latest active checkpoint for conversation
   */
  async getLatestActiveCheckpoint(
    conversationId: string,
    messageId?: string
  ): Promise<ToolExecutionCheckpoint | null> {
    const stmt = db.prepare(`
      SELECT * FROM tool_execution_checkpoints
      WHERE (conversation_id = ?${messageId ? ' OR conversation_id = ? OR message_id = ?' : ''})
        AND status = 'active'
      ORDER BY created_at DESC
      LIMIT 1
    `)

    const row = (
      messageId ? stmt.get(conversationId, messageId, messageId) : stmt.get(conversationId)
    ) as any

    if (!row) return null

    return this.hydrateCheckpoint(row)
  }

  /**
   * Update checkpoint status
   */
  async updateCheckpointStatus(
    id: string,
    status: ToolExecutionCheckpoint['status']
  ): Promise<void> {
    const stmt = db.prepare(`
      UPDATE tool_execution_checkpoints
      SET status = ?
      WHERE id = ?
    `)

    stmt.run(status, id)
  }

  /**
   * Mark stale checkpoints (older than TTL)
   */
  async markStaleCheckpoints(): Promise<number> {
    const stmt = db.prepare(`
      UPDATE tool_execution_checkpoints
      SET status = 'stale'
      WHERE status = 'active'
        AND datetime(expired_at) < datetime('now')
    `)

    const result = stmt.run()
    return result.changes
  }

  /**
   * Delete old checkpoints (cleanup)
   */
  async cleanupOldCheckpoints(olderThanDays: number = 7): Promise<number> {
    const stmt = db.prepare(`
      DELETE FROM tool_execution_checkpoints
      WHERE datetime(created_at) < datetime('now', '-' || ? || ' days')
    `)

    const result = stmt.run(olderThanDays)
    return result.changes
  }

  /**
   * Hydrate database row to checkpoint object
   */
  private hydrateCheckpoint(row: any): ToolExecutionCheckpoint {
    return {
      id: row.id,
      conversationId: row.conversation_id,
      messageId: row.message_id,
      stepIndex: row.step_index,
      createdAt: row.created_at,
      expiredAt: row.expired_at,
      status: row.status,
      userPrompt: row.user_prompt,
      currentModel: row.current_model,
      projectRoot: row.project_root,
      executedTools: JSON.parse(row.executed_tools),
      pendingTools: JSON.parse(row.pending_tools),
      failedTool: row.failed_tool ? JSON.parse(row.failed_tool) : undefined,
      budgetUsed: JSON.parse(row.budget_used),
      budgetMax: JSON.parse(row.budget_max),
      totalTools: row.total_tools,
      successCount: row.success_count,
      failureReason: row.failure_reason
    }
  }
}

export const checkpointManager = new CheckpointManager()
