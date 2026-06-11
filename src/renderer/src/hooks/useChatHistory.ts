import { useCallback } from 'react'
import { Message } from '../types/chat'
import { AGENT_MANIFEST } from '../stores/agent-store'
import { parseCompactSummaryContent } from '../../../../packages/shared/src/compact-summary'

function parseSqliteTimestamp(createdAt: string): Date {
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(createdAt)
  const isoValue = createdAt.includes('T') ? createdAt : createdAt.replace(' ', 'T')
  return new Date(hasTimezone ? isoValue : `${isoValue}Z`)
}

export function useChatHistory() {
  const loadHistory = useCallback(
    async (
      sessionId: string,
      options?: { limit?: number; beforeId?: string; beforeCreatedAt?: string }
    ): Promise<Message[]> => {
      if (!sessionId) return []
      try {
        const rows = await window.api.conversation.list({
          sessionId,
          limit: options?.limit ?? 30,
          beforeId: options?.beforeId,
          beforeCreatedAt: options?.beforeCreatedAt
        })
        const agentNameMap = new Map(AGENT_MANIFEST.map((a) => [a.id, a.name]))
        return rows.map((row) => {
          const agentName = agentNameMap.get(row.agent_id) || row.agent_id
          const isSummary = row.is_summary === 1
          const parsed = isSummary ? parseCompactSummaryContent(row.content) : null
          const displayContent = parsed?.summaryBody ?? row.content
          return {
            id: row.id,
            role: row.role as 'user' | 'assistant',
            content: displayContent,
            reasoning: row.reasoning || undefined,
            agentName:
              row.role === 'assistant'
                ? displayContent.startsWith('Error:')
                  ? 'System'
                  : agentName
                : undefined,
            timestamp: parseSqliteTimestamp(row.created_at),
            inputTokens: row.input_tokens || undefined,
            outputTokens: row.output_tokens || undefined,
            isSummary,
            isCompacted: row.is_compacted === 1,
            compactBoundary: parsed?.compactBoundary,
            responseDurationMs: row.duration_ms || undefined
          }
        })
      } catch {
        return []
      }
    },
    []
  )

  const clearHistory = useCallback(async (sessionId: string): Promise<void> => {
    if (!sessionId) return
    await window.api.conversation.clear({ sessionId })
  }, [])

  return { loadHistory, clearHistory }
}
