import type { ToolCall } from '../../providers/types'
import type { AgentExecutionContext } from '../runtime'
import type { ToolDispatchDatabase } from './tool-dispatch-types'
import {
  DB_ARG_TRUNCATE_THRESHOLD,
  DB_COMPRESSIBLE_KEYS,
  DB_COMPRESSIBLE_TOOLS
} from './tool-dispatch-constants'

/**
 * Truncates large content-like fields in tool args before persisting to SQLite.
 *
 * Full content is still sent to the model in the current turn — this compression
 * only affects the `tool_calls.tool_args` column in the database to prevent
 * storage bloat from repeated editFile/createFile operations.
 */
export function compressArgsForDB(
  toolName: string,
  args: Record<string, unknown>
): Record<string, unknown> {
  if (!DB_COMPRESSIBLE_TOOLS.has(toolName)) return args

  if (toolName === 'createFiles' && Array.isArray(args.files)) {
    let changed = false
    const files = args.files.map((file) => {
      if (!file || typeof file !== 'object') return file
      const normalizedFile = { ...(file as Record<string, unknown>) }
      const content = normalizedFile.content
      if (typeof content === 'string' && content.length > DB_ARG_TRUNCATE_THRESHOLD) {
        const lineCount = content.split('\n').length
        normalizedFile.content = `[truncated for DB storage: ${content.length} chars, ${lineCount} lines]`
        changed = true
      }
      return normalizedFile
    })
    return changed ? { ...args, files } : args
  }

  const result = { ...args }
  let changed = false
  for (const key of DB_COMPRESSIBLE_KEYS) {
    const val = result[key]
    if (typeof val === 'string' && val.length > DB_ARG_TRUNCATE_THRESHOLD) {
      const lineCount = val.split('\n').length
      result[key] = `[truncated for DB storage: ${val.length} chars, ${lineCount} lines]`
      changed = true
    }
  }
  return changed ? result : args
}

export interface SaveRunningToolCallsInput {
  db: ToolDispatchDatabase
  context: AgentExecutionContext
  toolCalls: ToolCall[]
}

/**
 * Persists tool calls with status `running` before execution so they survive cancellation.
 */
export function saveRunningToolCalls({ db, context, toolCalls }: SaveRunningToolCallsInput): {
  savedCount: number
  failedCount: number
} {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
  console.log('🔵 [PHASE 1 START] Saving running tool calls to DB')
  console.log(`   Total tool calls: ${toolCalls.length}`)
  console.log(`   Conversation ID (Session): ${context.sessionId || 'none'}`)
  console.log(`   Message ID: ${context.messageId}`)
  console.log(`   Project ID: ${context.projectId || 'unknown'}`)
  console.log(`   Agent ID: ${context.agentId}`)
  console.log(`   Step: ${context.steps}`)

  const effectiveConversationId = context.messageId

  console.log(`   🔧 Effective Conversation ID (Message ID): ${effectiveConversationId}`)
  console.log(`   🔧 Session ID: ${context.sessionId || 'none'}`)

  const insertRunningToolCall = db.prepare(`
    INSERT OR REPLACE INTO tool_calls (
      id, conversation_id, session_id, project_id, agent_id, step,
      tool_name, tool_args, tool_result, status
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'running')
  `)

  let savedCount = 0
  let failedCount = 0

  for (const toolCall of toolCalls) {
    try {
      const result = insertRunningToolCall.run(
        toolCall.id,
        effectiveConversationId,
        context.sessionId || null,
        context.projectId || 'unknown',
        context.agentId,
        context.steps,
        toolCall.name,
        JSON.stringify(toolCall.args)
      )
      savedCount++
      console.log(
        `   ✅ [${savedCount}/${toolCalls.length}] Saved: ${toolCall.name} (${toolCall.id.substring(0, 8)}...)`
      )
      console.log(`      Changes: ${result.changes}, Last Insert ID: ${result.lastInsertRowid}`)
    } catch (error) {
      failedCount++
      console.error(`   ❌ [FAILED] ${toolCall.name} (${toolCall.id}):`, error)
    }
  }

  console.log(`🔵 [PHASE 1 END] Summary: ${savedCount} saved, ${failedCount} failed`)
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')

  return { savedCount, failedCount }
}
