import { useCallback } from 'react'
import { Message, ReasoningPart } from '../types/chat'
import { AGENT_MANIFEST } from '../stores/agent-store'
import { parseCompactSummaryContent } from '../../../../packages/shared/src/compact-summary'

function parseSqliteTimestamp(createdAt: string): Date {
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(createdAt)
  const isoValue = createdAt.includes('T') ? createdAt : createdAt.replace(' ', 'T')
  return new Date(hasTimezone ? isoValue : `${isoValue}Z`)
}

function parseReasoningParts(serialized?: string | null, legacy?: string | null): ReasoningPart[] {
  if (serialized) {
    try {
      const parsed = JSON.parse(serialized)
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (part): part is ReasoningPart =>
            typeof part?.id === 'string' &&
            typeof part?.step === 'number' &&
            typeof part?.content === 'string' &&
            ['provider_summary', 'provider_reasoning', 'assistant_narration'].includes(part?.kind)
        )
      }
    } catch {
      // Use the legacy reasoning column when structured data is unavailable.
    }
  }
  return legacy?.trim()
    ? [
        {
          id: 'legacy-reasoning',
          step: 0,
          kind: 'provider_reasoning',
          content: legacy
        }
      ]
    : []
}

function mapConversationRows(rows: any[]): Message[] {
  const agentNameMap = new Map(AGENT_MANIFEST.map((agent) => [agent.id, agent.name]))

  return rows.map((row: any) => {
    const agentName = agentNameMap.get(row.agent_id) || row.agent_id
    const isSummary = row.is_summary === 1
    const parsed = isSummary ? parseCompactSummaryContent(row.content) : null
    const displayContent = parsed?.summaryBody ?? row.content
    const reasoningParts = parseReasoningParts(row.reasoning_parts, row.reasoning)

    let attachments = undefined
    if (row.attachments) {
      try {
        attachments = JSON.parse(row.attachments)
      } catch (err) {
        console.warn('Gagal mem-parsing attachments dari SQLite:', err)
      }
    }

    return {
      id: row.id,
      role: row.role as 'user' | 'assistant',
      content: displayContent,
      reasoning: row.reasoning || undefined,
      reasoningParts: reasoningParts.length > 0 ? reasoningParts : undefined,
      agentName:
        row.role === 'assistant'
          ? displayContent.startsWith('Error:')
            ? 'System'
            : agentName
          : undefined,
      timestamp: parseSqliteTimestamp(row.created_at),
      inputTokens: row.input_tokens || undefined,
      outputTokens: row.output_tokens || undefined,
      cachedReadTokens: row.cached_read_tokens || undefined,
      cacheCreationTokens: row.cache_creation_tokens || undefined,
      isSummary,
      isCompacted: row.is_compacted === 1,
      compactBoundary: parsed?.compactBoundary,
      responseDurationMs: row.duration_ms || undefined,
      attachments
    }
  })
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
        return mapConversationRows(rows)
      } catch {
        return []
      }
    },
    []
  )

  const searchHistory = useCallback(
    async ({
      sessionId,
      query,
      limit = 200
    }: {
      sessionId: string
      query: string
      limit?: number
    }): Promise<Message[]> => {
      if (!sessionId || !query.trim()) return []
      try {
        const rows = await window.api.conversation.search({ sessionId, query, limit })
        return mapConversationRows(rows)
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

  return { loadHistory, searchHistory, clearHistory }
}
