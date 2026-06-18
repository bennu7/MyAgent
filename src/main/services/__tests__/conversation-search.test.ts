import { describe, expect, it } from 'vitest'
import {
  clampConversationSearchLimit,
  escapeConversationSearchQuery,
  MAX_CONVERSATION_SEARCH_RESULTS
} from '../conversation-search'

describe('conversation search helpers', () => {
  it('escapes SQLite LIKE wildcard characters as literal text', () => {
    expect(escapeConversationSearchQuery(' 100%_done\\now ')).toBe('100\\%\\_done\\\\now')
  })

  it('clamps result limits to the supported range', () => {
    expect(clampConversationSearchLimit(0)).toBe(1)
    expect(clampConversationSearchLimit(25.9)).toBe(25)
    expect(clampConversationSearchLimit(999)).toBe(MAX_CONVERSATION_SEARCH_RESULTS)
    expect(clampConversationSearchLimit(Number.NaN)).toBe(MAX_CONVERSATION_SEARCH_RESULTS)
  })
})
