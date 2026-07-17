import db from '../db'
import { randomUUID } from 'crypto'

export interface ChatSessionRow {
  id: string
  project_id: string
  title: string
  is_archived: number
  created_at: string
  updated_at: string
  archived_at?: string | null
  selected_model?: string | null
  /** Active PTY session id bound to this chat for agent terminal tools. */
  bound_terminal_session_id?: string | null
  /** Active interactive playbook id (Phase 13 M3). */
  playbook_id?: string | null
}

export class ChatSessionService {
  listSessions(projectId: string): ChatSessionRow[] {
    return db
      .prepare(
        'SELECT * FROM chat_sessions WHERE project_id = ? AND is_archived = 0 ORDER BY updated_at DESC'
      )
      .all(projectId) as ChatSessionRow[]
  }

  getSession(sessionId: string): ChatSessionRow | undefined {
    return db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(sessionId) as
      ChatSessionRow | undefined
  }

  createSession(
    projectId: string,
    title: string = 'New Chat',
    selectedModel?: string | null
  ): ChatSessionRow {
    const id = randomUUID()
    db.prepare(
      'INSERT INTO chat_sessions (id, project_id, title, is_archived, selected_model, created_at, updated_at) VALUES (?, ?, ?, 0, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)'
    ).run(id, projectId, title, selectedModel ?? null)

    return db.prepare('SELECT * FROM chat_sessions WHERE id = ?').get(id) as ChatSessionRow
  }

  renameSession(sessionId: string, title: string): void {
    db.prepare(
      'UPDATE chat_sessions SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(title, sessionId)
  }

  archiveSession(sessionId: string): void {
    db.transaction(() => {
      // Archive the session itself
      db.prepare(
        'UPDATE chat_sessions SET is_archived = 1, archived_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
      ).run(sessionId)

      // Soft-archive messages inside the session
      db.prepare('UPDATE conversations SET is_archived = 1 WHERE session_id = ?').run(sessionId)

      // Update related tool calls inside this session's conversations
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

  touchSession(sessionId: string): void {
    db.prepare('UPDATE chat_sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
      sessionId
    )
  }

  updateSessionModel(sessionId: string, model: string | null): void {
    db.prepare(
      'UPDATE chat_sessions SET selected_model = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(model, sessionId)
  }

  /**
   * Binds (or clears) the terminal PTY session used by agent terminal tools
   * for this chat session.
   */
  updateBoundTerminal(sessionId: string, terminalSessionId: string | null): void {
    db.prepare(
      'UPDATE chat_sessions SET bound_terminal_session_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(terminalSessionId, sessionId)
  }

  /**
   * Sets or clears the interactive playbook for this chat session.
   * Playbooks never store credentials — only terminal state assumptions.
   */
  updatePlaybook(sessionId: string, playbookId: string | null): void {
    db.prepare(
      'UPDATE chat_sessions SET playbook_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?'
    ).run(playbookId, sessionId)
  }
}

export const chatSessionService = new ChatSessionService()
