import { ipcMain } from 'electron'
import { buildCompactSummaryContent } from '../../../packages/shared/src/compact-summary'
import { conversationService, type ConversationRow } from '../services/conversation-service'
import { MANUAL_COMPACT_MIN_USAGE_RATIO, tokenManager } from '../services/token-manager'
import { providerGateway } from '../providers/provider-gateway'
import { toolRegistry } from '../tools/tool-registry'
import { selectAutoCompactCandidates } from '../agent/llm/compaction-selection'
import type { Message } from '../providers/types'

interface RegisterConversationIpcHandlersDeps {
  buildSystemPrompt: (
    projectId?: string,
    providerId?: string
  ) => {
    systemPrompt: string
    projectPath: string | null
  }
  rehydrateHistory: (history: ConversationRow[]) => Message[]
  loadAvailableModels: () => Promise<any[]>
  summarizeRows: (input: {
    rows: ConversationRow[]
    selectedModel: string
    projectRoot?: string | null
  }) => Promise<{ summary: string | null; lastError?: string }>
}

export function registerConversationIpcHandlers(deps: RegisterConversationIpcHandlersDeps): void {
  const { buildSystemPrompt, rehydrateHistory, loadAvailableModels, summarizeRows } = deps

  ipcMain.handle(
    'conversation:list',
    async (_, { sessionId, limit = 100, beforeId, beforeCreatedAt }) => {
      if (!sessionId) return []
      return conversationService.listConversations(sessionId, limit, beforeId, beforeCreatedAt)
    }
  )

  ipcMain.handle('conversation:getLastModelUsage', async (_, { sessionId, modelId }) => {
    if (!sessionId || !modelId) return null
    return conversationService.getLastModelUsage({ sessionId, modelId })
  })

  ipcMain.handle('conversation:search', async (_, { sessionId, query, limit = 200 }) => {
    if (!sessionId || typeof query !== 'string' || !query.trim()) return []
    return conversationService.searchConversations({ sessionId, query, limit })
  })

  ipcMain.handle(
    'conversation:save',
    async (_, { id, sessionId, projectId, agentId, role, content }) => {
      conversationService.saveMessage({
        sessionId,
        projectId,
        agentId,
        role,
        content,
        messageId: id
      })
      return { success: true }
    }
  )

  ipcMain.handle('conversation:clear', async (_, { sessionId }) => {
    if (!sessionId) return { success: false }
    conversationService.clearHistory(sessionId)
    return { success: true }
  })

  ipcMain.handle('conversation:edit-and-truncate', async (_, { sessionId, messageId }) => {
    try {
      if (!sessionId || !messageId) {
        return { success: false, error: 'sessionId and messageId are required' }
      }
      const { archivedIds } = conversationService.editAndTruncate(sessionId, messageId)
      return { success: true, archivedIds }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to edit and truncate'
      console.error('conversation:edit-and-truncate error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle(
    'conversation:compact',
    async (_, { sessionId, projectId, agentId, selectedModel }) => {
      try {
        if (!sessionId || !projectId || !agentId || !selectedModel) {
          throw new Error('Parameter tidak lengkap untuk melakukan kompresi.')
        }

        const history = conversationService.loadHistory(sessionId, 1000)

        const providerId = providerGateway.getProviderIdForModel(selectedModel)
        const { systemPrompt, projectPath } = buildSystemPrompt(projectId, providerId ?? undefined)
        const tools = toolRegistry.list()
        const availableModels = await loadAvailableModels()
        // Strip any "providerId:modelId" composite prefix before looking up context
        // limits — see token:get-session-base-size in model-ipc.ts for the same fix.
        const cleanModel = providerGateway.cleanModelId(selectedModel)
        const contextLimit = tokenManager.getModelContextLimit(cleanModel, availableModels)
        const baseTokens = tokenManager.estimateRequestTokens({
          system: systemPrompt,
          messages: rehydrateHistory(history),
          tools
        })
        const usageRatio = contextLimit > 0 ? baseTokens / contextLimit : 0
        const minPct = Math.round(MANUAL_COMPACT_MIN_USAGE_RATIO * 100)
        const targetBudget = tokenManager.getManualCompactTargetBudget(contextLimit)

        if (usageRatio < MANUAL_COMPACT_MIN_USAGE_RATIO) {
          return {
            success: false,
            error: `Context usage is ${(usageRatio * 100).toFixed(1)}%. Manual compact requires at least ${minPct}% of the context window (~${Math.ceil(contextLimit * MANUAL_COMPACT_MIN_USAGE_RATIO).toLocaleString('en-US')} tokens for this model).`
          }
        }

        const compressible = history.filter((row) => row.is_summary !== 1 && row.role !== 'tool')
        const selection = selectAutoCompactCandidates({
          history,
          compressible,
          targetBudget,
          keepRecentOptions: [6, 4, 2, 1, 0],
          estimateAfterCompaction: (remainingHistory) =>
            tokenManager.estimateRequestTokens({
              system: systemPrompt,
              messages: rehydrateHistory(remainingHistory),
              tools
            })
        })
        const candidates: ConversationRow[] = selection?.candidates ?? []

        if (candidates.length === 0) {
          return {
            success: false,
            error: `Not enough older messages to compress. Add more conversation history or wait until context usage exceeds ${minPct}%.`
          }
        }

        const { summary, lastError } = await summarizeRows({
          rows: candidates,
          selectedModel,
          projectRoot: projectPath
        })
        if (!summary) {
          return {
            success: false,
            error: lastError
              ? `Failed to generate conversation summary: ${lastError}`
              : 'Failed to generate conversation summary.'
          }
        }

        const lastCompactedMsg = candidates[candidates.length - 1]
        const lastIdx = history.findIndex((row) => row.id === lastCompactedMsg.id)
        const allCompactedRows =
          selection?.allCompactedRows ??
          (lastIdx !== -1 ? history.slice(0, lastIdx + 1) : candidates)

        conversationService.saveMessage({
          sessionId,
          projectId,
          agentId,
          role: 'assistant',
          content: buildCompactSummaryContent(summary, allCompactedRows.length),
          isSummary: true
        })

        conversationService.compactMessages(allCompactedRows.map((row) => row.id))
        const refreshedHistory = conversationService.loadHistory(sessionId, 1000)
        const postCompactTokens = tokenManager.estimateRequestTokens({
          system: systemPrompt,
          messages: rehydrateHistory(refreshedHistory),
          tools
        })
        const reductionTokens = Math.max(0, baseTokens - postCompactTokens)
        const reductionPercent = baseTokens > 0 ? (reductionTokens / baseTokens) * 100 : 0

        return {
          success: true,
          summary,
          preCompactTokens: baseTokens,
          postCompactTokens,
          targetBudget,
          reductionTokens,
          reductionPercent,
          archivedCount: allCompactedRows.length
        }
      } catch (error: any) {
        console.error('Compact error:', error)
        return { success: false, error: error.message || 'Terjadi kesalahan saat kompresi.' }
      }
    }
  )

  ipcMain.handle(
    'conversation:getToolCalls',
    async (_, { conversationId, messageId }: { conversationId: string; messageId: string }) => {
      console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
      console.log('🔍 [IPC] conversation:getToolCalls called')
      console.log(`   Conversation ID: ${conversationId}`)
      console.log(`   Message ID: ${messageId}`)

      try {
        const db = (await import('../db')).default
        const query = `SELECT * FROM tool_calls
           WHERE conversation_id = ? OR conversation_id = ? OR session_id = ?
           ORDER BY step ASC, created_at ASC`

        console.log(`   📊 Executing query:`, query)
        console.log(`   Parameters: [${conversationId}, ${messageId}, ${conversationId}]`)

        const rows = db.prepare(query).all(conversationId, messageId, conversationId)

        console.log(`   ✅ Query result: ${rows?.length || 0} tool calls found`)
        if (rows && rows.length > 0) {
          console.log('   Tool calls:')
          rows.forEach((row: any, idx: number) => {
            console.log(
              `      ${idx + 1}. ${row.tool_name} (${row.id.substring(0, 8)}...) - status: ${row.status}`
            )
          })
        } else {
          console.log('   ⚠️ No tool calls found in DB')
        }
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')

        return rows || []
      } catch (error) {
        console.error('   ❌ [IPC] Failed to get tool calls:', error)
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━')
        return []
      }
    }
  )
}
