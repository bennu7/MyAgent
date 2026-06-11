import db from '../db'
import { randomUUID } from 'crypto'
import { logConversationSave, logConversationHistory } from '../logger'
import { chatSessionService } from './chat-session-service'

export interface ConversationRow {
  id: string
  session_id: string | null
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
  is_compacted?: number | null
  duration_ms?: number | null
  reasoning?: string | null
}

export class ConversationService {
  saveMessage(
    sessionId: string,
    projectId: string,
    agentId: string,
    role: string,
    content: string,
    inputTokens?: number,
    outputTokens?: number,
    isSummary: boolean = false,
    durationMs?: number,
    messageId?: string,
    reasoning?: string
  ): string {
    const id = messageId ?? randomUUID()
    db.prepare(
      'INSERT INTO conversations (id, session_id, project_id, agent_id, role, content, input_tokens, output_tokens, is_summary, is_archived, duration_ms, reasoning, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, CURRENT_TIMESTAMP)'
    ).run(
      id,
      sessionId,
      projectId,
      agentId,
      role,
      content,
      inputTokens ?? null,
      outputTokens ?? null,
      isSummary ? 1 : 0,
      durationMs ?? null,
      reasoning ?? null
    )
    logConversationSave(projectId, agentId, id, role, content.length)
    chatSessionService.touchSession(sessionId)
    return id
  }

  loadHistory(
    sessionId: string,
    limit: number = 50,
    includeCompacted: boolean = false
  ): ConversationRow[] {
    const query = includeCompacted
      ? `SELECT * FROM conversations 
         WHERE session_id = ? 
           AND COALESCE(is_archived, 0) = 0
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      : `SELECT * FROM conversations 
         WHERE session_id = ? 
           AND COALESCE(is_archived, 0) = 0
           AND COALESCE(is_compacted, 0) = 0
         ORDER BY created_at DESC, id DESC
         LIMIT ?`

    const history = db.prepare(query).all(sessionId, limit) as ConversationRow[]

    logConversationHistory(sessionId, history.length, history.length)
    return history.reverse()
  }

  clearHistory(sessionId: string): void {
    db.transaction(() => {
      // Soft-archive messages
      db.prepare('UPDATE conversations SET is_archived = 1 WHERE session_id = ?').run(sessionId)

      // Soft-archive related tool calls
      const msgIds = db
        .prepare('SELECT id FROM conversations WHERE session_id = ?')
        .all(sessionId) as Array<{ id: string }>

      const archiveToolCall = db.prepare(
        'UPDATE tool_calls SET status = ? WHERE conversation_id = ?'
      )
      for (const msg of msgIds) {
        archiveToolCall.run('archived', msg.id)
      }
    })()
  }

  listConversations(
    sessionId: string,
    limit: number = 100,
    beforeId?: string,
    beforeCreatedAt?: string
  ): any[] {
    let rows: ConversationRow[]
    if (beforeId && beforeCreatedAt) {
      rows = db
        .prepare(
          `SELECT * FROM conversations 
           WHERE session_id = ? 
             AND COALESCE(is_archived, 0) = 0 
             AND (created_at < ? OR (created_at = ? AND id < ?))
           ORDER BY created_at DESC, id DESC 
           LIMIT ?`
        )
        .all(sessionId, beforeCreatedAt, beforeCreatedAt, beforeId, limit) as ConversationRow[]
    } else {
      rows = db
        .prepare(
          `SELECT * FROM conversations 
           WHERE session_id = ? 
             AND COALESCE(is_archived, 0) = 0 
           ORDER BY created_at DESC, id DESC 
           LIMIT ?`
        )
        .all(sessionId, limit) as ConversationRow[]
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

  compactMessages(ids: string[]): void {
    if (ids.length === 0) return
    const compact = db.prepare('UPDATE conversations SET is_compacted = 1 WHERE id = ?')
    db.transaction((messageIds: string[]) => {
      for (const id of messageIds) {
        compact.run(id)
      }
    })(ids)
  }

  /**
   * Soft-archive the target user message and every active message after it in the session.
   * Used for "edit & re-send" (undo-send) flows.
   */
  editAndTruncate(sessionId: string, messageId: string): { archivedIds: string[] } {
    const history = db
      .prepare(
        `SELECT id, role FROM conversations
         WHERE session_id = ?
           AND COALESCE(is_archived, 0) = 0
         ORDER BY created_at ASC, id ASC`
      )
      .all(sessionId) as Array<{ id: string; role: string }>

    const targetIndex = history.findIndex((row) => row.id === messageId)
    if (targetIndex === -1) {
      throw new Error('Message not found in active session history')
    }

    if (history[targetIndex].role !== 'user') {
      throw new Error('Only user messages can be edited')
    }

    const idsToArchive = history.slice(targetIndex).map((row) => row.id)
    this.archiveMessages(idsToArchive)
    chatSessionService.touchSession(sessionId)

    return { archivedIds: idsToArchive }
  }
}

export const conversationService = new ConversationService()
