import type { ConversationRow } from '../../services/conversation-service'

export interface SelectAutoCompactCandidatesInput {
  history: ConversationRow[]
  compressible: ConversationRow[]
  targetBudget: number
  estimateAfterCompaction: (remainingHistory: ConversationRow[]) => number
  keepRecentOptions?: number[]
}

export interface AutoCompactCandidateSelection {
  candidates: ConversationRow[]
  allCompactedRows: ConversationRow[]
  projectedTokens: number
  keepRecent: number
}

/**
 * Selects how much history should be persisted into an auto-compact summary.
 *
 * The auto path must be stricter than ordinary trimming: if the newest turns
 * contain large write/search tool calls, preserving a fixed tail can leave the
 * next request above budget forever. This keeps as much recent context as
 * possible, but progressively compacts deeper until the projected request fits.
 */
export function selectAutoCompactCandidates({
  history,
  compressible,
  targetBudget,
  estimateAfterCompaction,
  keepRecentOptions = [8, 6, 4, 2, 1, 0]
}: SelectAutoCompactCandidatesInput): AutoCompactCandidateSelection | null {
  let best: AutoCompactCandidateSelection | null = null

  for (const keepRecent of keepRecentOptions) {
    const candidates = compressible.slice(0, Math.max(0, compressible.length - keepRecent))
    if (candidates.length === 0) continue

    const lastCompactedMsg = candidates[candidates.length - 1]
    const lastIdx = history.findIndex((row) => row.id === lastCompactedMsg.id)
    const allCompactedRows = lastIdx !== -1 ? history.slice(0, lastIdx + 1) : candidates
    const remainingHistory = lastIdx !== -1 ? history.slice(lastIdx + 1) : history
    const projectedTokens = estimateAfterCompaction(remainingHistory)
    const selection = { candidates, allCompactedRows, projectedTokens, keepRecent }

    if (projectedTokens <= targetBudget) {
      return selection
    }

    if (!best || projectedTokens < best.projectedTokens) {
      best = selection
    }
  }

  return best
}
