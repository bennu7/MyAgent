export const MAX_CONVERSATION_SEARCH_RESULTS = 200

/**
 * Escapes user text for a literal SQLite LIKE match.
 */
export function escapeConversationSearchQuery(query: string): string {
  return query.trim().replace(/[\\%_]/g, '\\$&')
}

export function clampConversationSearchLimit(
  limit: number = MAX_CONVERSATION_SEARCH_RESULTS
): number {
  if (!Number.isFinite(limit)) return MAX_CONVERSATION_SEARCH_RESULTS
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_CONVERSATION_SEARCH_RESULTS)
}
