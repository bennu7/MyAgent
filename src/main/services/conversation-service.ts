import db from '../db'
import { randomUUID } from 'crypto'
import { logConversationSave, logConversationHistory } from '../logger'

export class ConversationService {
  saveMessage(
    projectId: string,
    agentId: string,
    role: string,
    content: string,
    inputTokens?: number,
    outputTokens?: number
  ): string {
    const id = randomUUID()
    db.prepare(
      'INSERT INTO conversations (id, project_id, agent_id, role, content, input_tokens, output_tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
    ).run(id, projectId, agentId, role, content, inputTokens ?? null, outputTokens ?? null)
    logConversationSave(projectId, agentId, id, role, content.length)
    return id
  }

  loadHistory(
    projectId: string,
    agentId: string,
    limit: number = 20
  ): Array<{ role: string; content: string }> {
    const history = db
      .prepare(
        `SELECT role, content FROM conversations 
         WHERE project_id = ? AND agent_id = ? 
         ORDER BY created_at ASC
         LIMIT ?`
      )
      .all(projectId, agentId, limit) as Array<{ role: string; content: string }>

    logConversationHistory(agentId, history.length, history.length)
    return history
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
    if (agentId) {
      return db
        .prepare(
          'SELECT * FROM conversations WHERE project_id = ? AND agent_id = ? ORDER BY created_at ASC LIMIT ?'
        )
        .all(projectId, agentId, limit)
    }
    return db
      .prepare('SELECT * FROM conversations WHERE project_id = ? ORDER BY created_at ASC LIMIT ?')
      .all(projectId, limit)
  }
}

export const conversationService = new ConversationService()
