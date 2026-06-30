import db from '../db'
import { randomUUID, createHash } from 'crypto'
import { logConversationSave, logConversationHistory } from '../logger'
import { chatSessionService } from './chat-session-service'
import type { ReasoningDisplayPart } from '../providers/reasoning-utils'
import { serializeReasoningParts } from '../providers/reasoning-utils'
import * as fs from 'fs'
import { join } from 'path'
import * as os from 'os'
import { clampConversationSearchLimit, escapeConversationSearchQuery } from './conversation-search'
import { sanitizeAssistantOutput } from '../../../packages/shared/src/assistant-output-sanitizer'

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
  cached_read_tokens?: number | null
  cache_creation_tokens?: number | null
  is_summary?: number | null
  is_archived?: number | null
  is_compacted?: number | null
  duration_ms?: number | null
  reasoning?: string | null
  reasoning_parts?: string | null
  attachments?: string | null
}

export interface SaveMessageInput {
  sessionId: string
  projectId: string
  agentId: string
  role: string
  content: string
  inputTokens?: number
  outputTokens?: number
  cachedReadTokens?: number
  cacheCreationTokens?: number
  isSummary?: boolean
  isArchived?: boolean
  durationMs?: number
  messageId?: string
  reasoning?: string
  reasoningParts?: ReasoningDisplayPart[]
  attachments?: any[]
  modelId?: string
  providerId?: string
}

export interface SaveToolCallInput {
  id: string
  projectId: string
  agentId: string
  step: number
  toolName: string
  toolArgs: Record<string, unknown>
  toolResult?: unknown
  status: 'executing' | 'completed' | 'skipped' | 'failed'
  durationMs?: number
  resultSizeBytes?: number
  agentTier?: string
  parentRunId?: string
}

export interface SaveAssistantRunInput extends Omit<SaveMessageInput, 'role' | 'messageId'> {
  toolCalls: SaveToolCallInput[]
  runId?: string
}

export class ConversationService {
  /**
   * Persists one conversation row and returns its stable ID.
   */
  saveMessage({
    sessionId,
    projectId,
    agentId,
    role,
    content,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cacheCreationTokens,
    isSummary = false,
    isArchived = false,
    durationMs,
    messageId,
    reasoning,
    reasoningParts,
    attachments,
    modelId,
    providerId
  }: SaveMessageInput): string {
    let processedAttachments = attachments
    if (attachments && Array.isArray(attachments)) {
      processedAttachments = attachments.map((att: any) => {
        if (att && typeof att.dataUrl === 'string' && att.dataUrl.startsWith('data:')) {
          try {
            const parts = att.dataUrl.split(',')
            const base64Data = parts[1] || parts[0]
            const buffer = Buffer.from(base64Data, 'base64')
            const sha256Hash = createHash('sha256').update(buffer).digest('hex')

            const dirPath = join(os.homedir(), '.myagent', 'attachments')
            if (!fs.existsSync(dirPath)) {
              fs.mkdirSync(dirPath, { recursive: true })
            }
            const filePath = join(dirPath, `${sha256Hash}.webp`)
            if (!fs.existsSync(filePath)) {
              fs.writeFileSync(filePath, buffer)
            }

            return {
              ...att,
              dataUrl: `myagent-attachment://${sha256Hash}`
            }
          } catch (error) {
            console.error('Failed to save attachment to disk in saveMessage:', error)
          }
        }
        return att
      })
    }

    const normalizedContent = role === 'assistant' ? sanitizeAssistantOutput(content) : content
    const id = messageId ?? randomUUID()
    db.prepare(
      'INSERT INTO conversations (id, session_id, project_id, agent_id, role, content, input_tokens, output_tokens, cached_read_tokens, cache_creation_tokens, is_summary, is_archived, duration_ms, reasoning, reasoning_parts, attachments, model_id, provider_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
    ).run(
      id,
      sessionId,
      projectId,
      agentId,
      role,
      normalizedContent,
      inputTokens ?? null,
      outputTokens ?? null,
      cachedReadTokens ?? null,
      cacheCreationTokens ?? null,
      isSummary ? 1 : 0,
      isArchived ? 1 : 0,
      durationMs ?? null,
      reasoning ?? null,
      serializeReasoningParts(reasoningParts ?? []) ?? null,
      processedAttachments ? JSON.stringify(processedAttachments) : null,
      modelId ?? null,
      providerId ?? null
    )
    logConversationSave(projectId, agentId, id, role, normalizedContent.length)
    chatSessionService.touchSession(sessionId)
    return id
  }

  /**
   * Atomically persists the final assistant message and all tool calls from its run.
   *
   * A failed tool-call insert rolls back the assistant row so reload never exposes
   * a partially persisted agent execution.
   */
  saveAssistantRun({
    sessionId,
    projectId,
    agentId,
    content,
    inputTokens,
    outputTokens,
    cachedReadTokens,
    cacheCreationTokens,
    durationMs,
    reasoning,
    reasoningParts,
    modelId,
    providerId,
    toolCalls,
    runId
  }: SaveAssistantRunInput): string {
    const assistantId = randomUUID()
    const transaction = db.transaction(() => {
      this.saveMessage({
        sessionId,
        projectId,
        agentId,
        role: 'assistant',
        content,
        inputTokens,
        outputTokens,
        cachedReadTokens,
        cacheCreationTokens,
        durationMs,
        messageId: assistantId,
        reasoning,
        reasoningParts,
        modelId,
        providerId
      })

      // Reassign tool_calls saved during execution with runId to the new assistantId
      if (runId) {
        db.prepare(
          'UPDATE tool_calls SET conversation_id = ? WHERE conversation_id = ? AND session_id = ?'
        ).run(assistantId, runId, sessionId)
      }

      const insertToolCall = db.prepare(`
        INSERT OR REPLACE INTO tool_calls (
          id, conversation_id, session_id, project_id, agent_id, step,
          tool_name, tool_args, tool_result, status, duration_ms, result_size_bytes,
          agent_tier, parent_run_id
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      for (const toolCall of toolCalls) {
        insertToolCall.run(
          toolCall.id,
          assistantId,
          sessionId,
          toolCall.projectId,
          toolCall.agentId,
          toolCall.step,
          toolCall.toolName,
          JSON.stringify(toolCall.toolArgs),
          toolCall.toolResult === undefined ? null : JSON.stringify(toolCall.toolResult),
          toolCall.status,
          toolCall.durationMs ?? null,
          toolCall.resultSizeBytes ?? null,
          toolCall.agentTier ?? null,
          toolCall.parentRunId ?? null
        )
      }
    })
    transaction()
    return assistantId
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

    this.runAttachmentGarbageCollection()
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

  /**
   * Searches non-archived messages without loading the full session into memory.
   *
   * Results are capped and returned in chronological order so the renderer can
   * display a compact search-only message list.
   */
  searchConversations({
    sessionId,
    query,
    limit = 200
  }: {
    sessionId: string
    query: string
    limit?: number
  }): ConversationRow[] {
    const normalizedQuery = query.trim()
    if (!normalizedQuery) return []

    const escapedQuery = escapeConversationSearchQuery(normalizedQuery)
    const safeLimit = clampConversationSearchLimit(limit)
    const rows = db
      .prepare(
        `SELECT * FROM conversations
         WHERE session_id = ?
           AND COALESCE(is_archived, 0) = 0
           AND content LIKE ? ESCAPE '\\' COLLATE NOCASE
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .all(sessionId, `%${escapedQuery}%`, safeLimit) as ConversationRow[]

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

    this.runAttachmentGarbageCollection()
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

  /**
   * Returns the token usage from the last assistant message that used a specific model
   * in a given session. Used to restore gauge display when switching back to a
   * previously-used model.
   *
   * Returns null if no assistant message with the specified model exists in the session.
   */
  getLastModelUsage({
    sessionId,
    modelId
  }: {
    sessionId: string
    modelId: string
  }): { inputTokens: number; outputTokens: number; cachedReadTokens: number } | null {
    let cleanModelId = modelId
    if (modelId.includes(':')) {
      const parts = modelId.split(':')
      cleanModelId = parts.slice(1).join(':')
    }

    const row = db
      .prepare(
        `SELECT input_tokens, output_tokens, cached_read_tokens
       FROM conversations
       WHERE session_id = ? AND model_id = ? AND role = 'assistant'
       ORDER BY created_at DESC LIMIT 1`
      )
      .get(sessionId, cleanModelId) as
      | {
          input_tokens: number | null
          output_tokens: number | null
          cached_read_tokens: number | null
        }
      | undefined

    if (!row) return null

    return {
      inputTokens: row.input_tokens || 0,
      outputTokens: row.output_tokens || 0,
      cachedReadTokens: row.cached_read_tokens || 0
    }
  }

  /**
   * Run garbage collection for attachments.
   * Compares the files in ~/.myagent/attachments/ with active database records,
   * and deletes orphaned files.
   */
  runAttachmentGarbageCollection(): void {
    try {
      const dirPath = join(os.homedir(), '.myagent', 'attachments')
      if (!fs.existsSync(dirPath)) {
        return
      }

      // Query all active messages with attachments
      const activeRows = db
        .prepare(
          'SELECT attachments FROM conversations WHERE COALESCE(is_archived, 0) = 0 AND attachments IS NOT NULL'
        )
        .all() as Array<{ attachments: string }>

      const activeHashes = new Set<string>()

      for (const row of activeRows) {
        if (!row.attachments) continue
        try {
          const attachments = JSON.parse(row.attachments)
          if (Array.isArray(attachments)) {
            for (const att of attachments) {
              if (
                att &&
                typeof att.dataUrl === 'string' &&
                att.dataUrl.startsWith('myagent-attachment://')
              ) {
                const hash = att.dataUrl.replace('myagent-attachment://', '')
                if (/^[a-f0-9]{64}$/i.test(hash)) {
                  activeHashes.add(hash)
                }
              }
            }
          }
        } catch (e) {
          console.error('Error parsing attachments JSON during GC:', e)
        }
      }

      // Scan attachments directory and delete orphaned files
      const files = fs.readdirSync(dirPath)
      let deletedCount = 0
      for (const file of files) {
        if (file.endsWith('.webp')) {
          const hash = file.substring(0, file.length - 5) // strip '.webp'
          if (!activeHashes.has(hash)) {
            try {
              fs.unlinkSync(join(dirPath, file))
              deletedCount++
            } catch (err) {
              console.error(`Failed to delete orphaned attachment file ${file}:`, err)
            }
          }
        }
      }
      if (deletedCount > 0) {
        console.log(`[Attachment GC] Deleted ${deletedCount} orphaned attachment(s).`)
      }
    } catch (error) {
      console.error('[Attachment GC] Error during garbage collection:', error)
    }
  }
}

export const conversationService = new ConversationService()
