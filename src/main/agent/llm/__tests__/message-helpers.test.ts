import { describe, expect, it } from 'vitest'
import { selectAutoCompactCandidates } from '../compaction-selection'
import type { ConversationRow } from '../../../services/conversation-service'

function row(id: string): ConversationRow {
  return {
    id,
    session_id: 'session-1',
    project_id: 'project-1',
    agent_id: 'agent-1',
    role: 'assistant',
    content: id,
    created_at: id,
    is_summary: 0,
    is_compacted: 0,
    is_archived: 0
  } as ConversationRow
}

describe('selectAutoCompactCandidates', () => {
  it('compacts deeper when preserving the fixed recent tail would exceed budget', () => {
    const history = Array.from({ length: 12 }, (_, index) => row(`m${index}`))
    const compressible = history

    const selection = selectAutoCompactCandidates({
      history,
      compressible,
      targetBudget: 100,
      keepRecentOptions: [8, 6, 4, 2, 1, 0],
      estimateAfterCompaction: (remainingHistory) => {
        // Simulate a real session where recent write/search turns are the heavy part.
        if (remainingHistory.length >= 8) return 300
        if (remainingHistory.length >= 6) return 180
        if (remainingHistory.length >= 4) return 120
        if (remainingHistory.length >= 2) return 80
        return 30
      }
    })

    expect(selection?.keepRecent).toBe(2)
    expect(selection?.projectedTokens).toBe(80)
    expect(selection?.allCompactedRows).toHaveLength(10)
  })

  it('falls back to the smallest projected payload when no option fits', () => {
    const history = Array.from({ length: 4 }, (_, index) => row(`m${index}`))

    const selection = selectAutoCompactCandidates({
      history,
      compressible: history,
      targetBudget: 10,
      keepRecentOptions: [2, 1, 0],
      estimateAfterCompaction: (remainingHistory) => 100 + remainingHistory.length
    })

    expect(selection?.keepRecent).toBe(0)
    expect(selection?.projectedTokens).toBe(100)
    expect(selection?.allCompactedRows).toHaveLength(4)
  })
})
