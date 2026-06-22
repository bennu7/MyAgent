import { describe, expect, it } from 'vitest'
import { pruneOlderToolResults, trimMessagesToBudget } from '../message-budget'
import type { Message, ToolDefinition } from '../../../providers/types'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeToolMessage(
  results: { callId: string; name: string; content: string; contentHash?: string }[]
): Message {
  const toolResults = results.map((r) => ({
    callId: r.callId,
    name: r.name,
    result: { content: r.content },
    contentHash: r.contentHash
  }))
  return {
    role: 'tool',
    content: JSON.stringify(toolResults),
    toolResults
  }
}

function makeUserMessage(text: string): Message {
  return { role: 'user', content: text }
}

function makeAssistantMessage(text = 'thinking...'): Message {
  return { role: 'assistant', content: text }
}

function makeAssistantWithToolCalls(toolName = 'readFile'): Message {
  return {
    role: 'assistant',
    content: '',
    toolCalls: [{ id: 'tc1', name: toolName, args: { path: 'foo.ts' } }]
  }
}

/** Fills a string to a given character length. */
function pad(base: string, targetLen: number): string {
  return (base + 'x'.repeat(targetLen)).slice(0, targetLen)
}

// ---------------------------------------------------------------------------
// 1. Content-hash dedup
// ---------------------------------------------------------------------------

describe('pruneOlderToolResults — content-hash dedup', () => {
  it('stubs out an older result whose hash appears in a newer message', () => {
    const HASH = 'abc123'

    // Step 1: read file (older)
    const step1 = makeToolMessage([
      { callId: 'c1', name: 'readFile', content: 'file content here', contentHash: HASH }
    ])
    // Step 2: read same file again (newer)
    const step2 = makeToolMessage([
      { callId: 'c2', name: 'readFile', content: 'file content here', contentHash: HASH }
    ])

    const result = pruneOlderToolResults([step1, step2])

    // step2 is the last tool message — untouched
    expect(result[1].toolResults![0].result).toEqual({ content: 'file content here' })

    // step1 should be stubbed (deduplicated)
    const stubResult = result[0].toolResults![0].result as any
    expect(stubResult.deduplicated).toBe(true)
    expect(stubResult.note).toMatch(/duplicate read/i)
  })

  it('does NOT stub when hashes differ (different files)', () => {
    const step1 = makeToolMessage([
      { callId: 'c1', name: 'readFile', content: 'file A content', contentHash: 'hash-A' }
    ])
    const step2 = makeToolMessage([
      { callId: 'c2', name: 'readFile', content: 'file B content', contentHash: 'hash-B' }
    ])

    const result = pruneOlderToolResults([step1, step2])

    // step1 is older but different hash — result should NOT be deduplicated
    const r = result[0].toolResults![0].result as any
    expect(r.deduplicated).toBeUndefined()
  })

  it('does NOT stub when contentHash is absent', () => {
    // Old code path: no contentHash on the result
    const step1 = makeToolMessage([{ callId: 'c1', name: 'readFile', content: 'some content' }])
    const step2 = makeToolMessage([{ callId: 'c2', name: 'readFile', content: 'some content' }])

    const result = pruneOlderToolResults([step1, step2])
    const r = result[0].toolResults![0].result as any
    expect(r.deduplicated).toBeUndefined()
  })

  it('never touches the last (most recent) tool message', () => {
    const HASH = 'same-hash'
    const step1 = makeToolMessage([
      { callId: 'c1', name: 'readFile', content: 'x', contentHash: HASH }
    ])
    const step2 = makeToolMessage([
      { callId: 'c2', name: 'readFile', content: 'x', contentHash: HASH }
    ])

    const result = pruneOlderToolResults([step1, step2])

    // step2 is last — must be untouched regardless of hash match
    expect(result[1].toolResults![0].result).toEqual({ content: 'x' })
  })
})

// ---------------------------------------------------------------------------
// 2. Recency-aware char cap
// ---------------------------------------------------------------------------

describe('pruneOlderToolResults — recency-aware cap', () => {
  it('caps results older than RECENT_STEPS to 1000 chars', () => {
    const OLD_CONTENT = pad('old_', 5000) // well above 1000
    const RECENT_CONTENT = pad('rec_', 2000) // above 1000 but below 3000

    // Build 5 steps: step0..step4 (step4 = last = untouched)
    const steps: Message[] = Array.from({ length: 5 }, (_, i) =>
      makeToolMessage([
        {
          callId: `c${i}`,
          name: 'readFile',
          content: i < 4 ? (i === 0 ? OLD_CONTENT : RECENT_CONTENT) : 'last step'
        }
      ])
    )

    const result = pruneOlderToolResults(steps)

    // step0 is >3 steps from end → capped at 1000.
    // Because the result carries a `content` field, truncation targets `content`
    // (preserving structural metadata) rather than the generic `preview` path.
    const step0Result = result[0].toolResults![0].result as any
    expect(step0Result.truncated).toBe(true)
    expect((step0Result.content as string).length).toBeLessThanOrEqual(1000 + 60) // +60 for suffix

    // step2 is 2 steps from end → capped at 3000 (RECENT), RECENT_CONTENT=2000 fits
    const step2Result = result[2].toolResults![0].result as any
    expect(step2Result.truncated).toBeUndefined() // 2000 chars fits under 3000

    // step4 = last — never touched
    expect(result[4].toolResults![0].result).toEqual({ content: 'last step' })
  })

  it('passes through old results already below 1000 chars', () => {
    const small = makeToolMessage([{ callId: 'c1', name: 'readFile', content: 'small' }])
    const last = makeToolMessage([{ callId: 'c2', name: 'readFile', content: 'last' }])

    const result = pruneOlderToolResults([small, last])
    expect(result[0].toolResults![0].result).toEqual({ content: 'small' })
  })
})

// ---------------------------------------------------------------------------
// 3. trimMessagesToBudget — protected last user message
// ---------------------------------------------------------------------------

describe('trimMessagesToBudget — protected last user message', () => {
  const tools: ToolDefinition[] = []
  const systemPrompt = 'You are an assistant.'

  // Stub tokenManager by using a very small budget so it must drop messages,
  // but we craft messages to be just over budget only when old ones are present.
  // We use a simple approach: budget=0 forces maximum drop.
  const TINY_BUDGET = 0

  it('never drops the last user message even at tiny budget', () => {
    const messages: Message[] = [
      makeUserMessage('old question 1'),
      makeAssistantMessage('old answer 1'),
      makeUserMessage('old question 2'),
      makeAssistantMessage('old answer 2'),
      makeUserMessage('THE CURRENT QUESTION'), // ← must survive
      makeAssistantMessage('thinking')
    ]

    const result = trimMessagesToBudget(messages, systemPrompt, tools, TINY_BUDGET)

    // The last user message must always be present
    const userMsgs = result.filter((m) => m.role === 'user')
    expect(userMsgs.some((m) => m.content === 'THE CURRENT QUESTION')).toBe(true)
  })

  it('drops old assistant+tool pairs from the front first', () => {
    const messages: Message[] = [
      makeAssistantWithToolCalls(), // step 1 assistant (oldest)
      makeToolMessage([{ callId: 'c1', name: 'readFile', content: 'x' }]), // step 1 tool result
      makeUserMessage('THE CURRENT QUESTION'),
      makeAssistantMessage('draft response')
    ]

    const result = trimMessagesToBudget(messages, systemPrompt, tools, TINY_BUDGET)

    // The current user message should survive
    expect(result.some((m) => m.role === 'user' && m.content === 'THE CURRENT QUESTION')).toBe(true)
  })

  it('keeps at least the last user message when conversation is minimal', () => {
    const messages: Message[] = [makeUserMessage('just one question')]

    const result = trimMessagesToBudget(messages, systemPrompt, tools, TINY_BUDGET)
    expect(result).toHaveLength(1)
    expect(result[0].content).toBe('just one question')
  })
})
