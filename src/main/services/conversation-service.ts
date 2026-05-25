import db from '../db'
import { randomUUID } from 'crypto'
import { logConversationSave, logConversationHistory } from '../logger'

export interface ConversationRow {
  id: string
  project_id: string
  agent_id: string
  role: string
  content: string
  tool_calls?: string | null
  created_at: string
  input_tokens?: number | null
  output_tokens?: number | null
  is_summary?: number | null
  is_archived?: number | null
  duration_ms?: number | null
}

export class ConversationService {
  saveMessage(
    projectId: string,
    agentId: string,
    role: string,
    content: string,
    inputTokens?: number,
    outputTokens?: number,
    isSummary: boolean = false,
    durationMs?: number
  ): string {
    const id = randomUUID()
    db.prepare(
      'INSERT INTO conversations (id, project_id, agent_id, role, content, input_tokens, output_tokens, is_summary, is_archived, duration_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP)'
    ).run(
      id,
      projectId,
      agentId,
      role,
      content,
      inputTokens ?? null,
      outputTokens ?? null,
      isSummary ? 1 : 0,
      durationMs ?? null
    )
    logConversationSave(projectId, agentId, id, role, content.length)
    return id
  }

  loadHistory(projectId: string, agentId: string, limit: number = 20): ConversationRow[] {
    const history = db
      .prepare(
        `SELECT * FROM conversations 
         WHERE project_id = ? AND agent_id = ? 
           AND COALESCE(is_archived, 0) = 0
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(projectId, agentId, limit) as ConversationRow[]

    logConversationHistory(agentId, history.length, history.length)
    return history.reverse()
  }

  clearHistory(projectId: string, agentId?: string): void {
    if (agentId) {
      db.prepare('DELETE FROM tool_calls WHERE project_id = ? AND agent_id = ?').run(
        projectId,
        agentId
      )
      db.prepare('DELETE FROM conversations WHERE project_id = ? AND agent_id = ?').run(
        projectId,
        agentId
      )
    } else {
      db.prepare('DELETE FROM tool_calls WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM conversations WHERE project_id = ?').run(projectId)
    }
  }

  listConversations(projectId: string, agentId?: string, limit: number = 100): any[] {
    let rows: ConversationRow[]
    if (agentId) {
      rows = db
        .prepare(
          'SELECT * FROM conversations WHERE project_id = ? AND agent_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY created_at DESC LIMIT ?'
        )
        .all(projectId, agentId, limit) as ConversationRow[]
    } else {
      rows = db
        .prepare(
          'SELECT * FROM conversations WHERE project_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY created_at DESC LIMIT ?'
        )
        .all(projectId, limit) as ConversationRow[]
    }
    return rows.reverse()
  }

  archiveMessages(ids: string[]): void {
    if (ids.length === 0) return
    const archive = db.prepare('UPDATE conversations SET is_archived = 1 WHERE id = ?')
    const archiveToolCalls = db.prepare(
      'UPDATE tool_calls SET status = ? WHERE conversation_id = ?'
    )
    db.transaction((messageIds: string[]) => {
      for (const id of messageIds) {
        archive.run(id)
        archiveToolCalls.run('archived', id)
      }
    })(ids)
  }
}

export const conversationService = new ConversationService()
