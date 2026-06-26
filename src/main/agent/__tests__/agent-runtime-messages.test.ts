import { describe, it, expect } from 'vitest'
import { trimMessagesToBudget, pruneOlderToolResults, pruneOlderToolCallArgs } from '../budget'
import type { Message } from '../../providers/types'

describe('trimMessagesToBudget', () => {
  it('removes assistant tool calls together with their tool results', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call-1', name: 'readFile', args: { path: 'large.ts' } }],
        providerReasoning: { type: 'reasoning_content', content: 'x'.repeat(500) }
      },
      {
        role: 'tool',
        content: 'x'.repeat(500),
        toolResults: [{ callId: 'call-1', name: 'readFile', result: { content: 'large' } }]
      },
      { role: 'user', content: 'Continue' }
    ]

    const trimmed = trimMessagesToBudget(messages, '', [], 10)
    expect(trimmed).toEqual([{ role: 'user', content: 'Continue' }])
  })
})

describe('pruneOlderToolResults', () => {
  it('does not modify messages if there are no tool messages', () => {
    const messages: Message[] = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'hi' }
    ]
    expect(pruneOlderToolResults(messages)).toEqual(messages)
  })

  it('keeps the most recent tool message fully intact', () => {
    const messages: Message[] = [
      { role: 'user', content: 'run' },
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '1', name: 'readFile', result: { content: 'a'.repeat(2000) } }
        ]),
        toolResults: [{ callId: '1', name: 'readFile', result: { content: 'a'.repeat(2000) } }]
      }
    ]
    const processed = pruneOlderToolResults(messages)
    expect(processed[1].toolResults?.[0].result).toEqual({ content: 'a'.repeat(2000) })
  })

  it('prunes older tool messages with content field to 1000 characters', () => {
    const messages: Message[] = [
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '1', name: 'readFile', result: { content: 'a'.repeat(2000) } }
        ]),
        toolResults: [{ callId: '1', name: 'readFile', result: { content: 'a'.repeat(2000) } }]
      },
      { role: 'assistant', content: 'next' },
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '1.5', name: 'readFile', result: { content: 'b'.repeat(10) } }
        ]),
        toolResults: [{ callId: '1.5', name: 'readFile', result: { content: 'b'.repeat(10) } }]
      },
      { role: 'assistant', content: 'next' },
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '1.6', name: 'readFile', result: { content: 'b'.repeat(10) } }
        ]),
        toolResults: [{ callId: '1.6', name: 'readFile', result: { content: 'b'.repeat(10) } }]
      },
      { role: 'assistant', content: 'next' },
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '2', name: 'readFile', result: { content: 'b'.repeat(10) } }
        ]),
        toolResults: [{ callId: '2', name: 'readFile', result: { content: 'b'.repeat(10) } }]
      }
    ]
    const processed = pruneOlderToolResults(messages)

    // The first tool message is older, so its content should be truncated
    const firstResult = processed[0].toolResults?.[0].result as any
    expect(firstResult.content).toHaveLength(
      1000 + '\n...[old tool result truncated to save tokens]'.length
    )
    expect(firstResult.content.startsWith('a'.repeat(1000))).toBe(true)
    expect(firstResult.truncated).toBe(true)

    // The second tool message is the most recent one, so it remains intact
    const secondResult = processed[6].toolResults?.[0].result as any
    expect(secondResult.content).toBe('b'.repeat(10))
    expect(secondResult.truncated).toBeUndefined()
  })

  it('generically prunes older tool messages without content field if serialized size is large', () => {
    const largeObject = { data: 'x'.repeat(2000), foo: 'bar' }
    const messages: Message[] = [
      {
        role: 'tool',
        content: JSON.stringify([{ callId: '1', name: 'grepFile', result: largeObject }]),
        toolResults: [{ callId: '1', name: 'grepFile', result: largeObject }]
      },
      { role: 'assistant', content: 'next' },
      {
        role: 'tool',
        content: JSON.stringify([{ callId: '1.5', name: 'grepFile', result: { foo: 'bar' } }]),
        toolResults: [{ callId: '1.5', name: 'grepFile', result: { foo: 'bar' } }]
      },
      { role: 'assistant', content: 'next' },
      {
        role: 'tool',
        content: JSON.stringify([{ callId: '1.6', name: 'grepFile', result: { foo: 'bar' } }]),
        toolResults: [{ callId: '1.6', name: 'grepFile', result: { foo: 'bar' } }]
      },
      { role: 'assistant', content: 'next' },
      {
        role: 'tool',
        content: JSON.stringify([{ callId: '2', name: 'grepFile', result: { foo: 'bar' } }]),
        toolResults: [{ callId: '2', name: 'grepFile', result: { foo: 'bar' } }]
      }
    ]
    const processed = pruneOlderToolResults(messages)

    const firstResult = processed[0].toolResults?.[0].result as any
    expect(firstResult.truncated).toBe(true)
    expect(firstResult.originalChars).toBe(JSON.stringify(largeObject).length)
    expect(firstResult.preview).toHaveLength(
      1000 + '\n...[old tool result truncated to save tokens]'.length
    )
  })
})

describe('pruneOlderToolCallArgs', () => {
  const big = 'x'.repeat(6000) // above the 5000-char threshold

  it('compresses large editFile args in older assistant messages', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '1', name: 'editFile', args: { path: 'a.ts', content: big } }]
      },
      { role: 'tool', content: '{}', toolResults: [] },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '2', name: 'editFile', args: { path: 'b.ts', content: big } }]
      }
    ]
    const processed = pruneOlderToolCallArgs(messages)

    // Older assistant (idx 0) is compressed; most recent (idx 2) stays full.
    const oldArgs = processed[0].toolCalls?.[0].args as Record<string, unknown>
    expect(typeof oldArgs.content).toBe('string')
    expect((oldArgs.content as string).startsWith('[compressed')).toBe(true)
    expect(oldArgs.path).toBe('a.ts')

    const recentArgs = processed[2].toolCalls?.[0].args as Record<string, unknown>
    expect(recentArgs.content).toBe(big)
  })

  it('leaves small args untouched', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '1', name: 'createFile', args: { path: 's.ts', content: 'small' } }]
      },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '2', name: 'readFile', args: { path: 'r.ts' } }]
      }
    ]
    const processed = pruneOlderToolCallArgs(messages)
    expect(processed).toEqual(messages)
  })

  it('returns messages unchanged when there are no assistant tool calls', () => {
    const messages: Message[] = [
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' }
    ]
    expect(pruneOlderToolCallArgs(messages)).toEqual(messages)
  })

  it('compresses patchFile new_str/old_str/anchor_str fields', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          {
            id: '1',
            name: 'patchFile',
            args: { path: 'a.ts', operation: 'str_replace', old_str: big, new_str: big }
          }
        ]
      },
      { role: 'tool', content: '{}', toolResults: [] },
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '2', name: 'readFile', args: { path: 'r.ts' } }]
      }
    ]
    const processed = pruneOlderToolCallArgs(messages)
    const args = processed[0].toolCalls?.[0].args as Record<string, unknown>
    expect((args.old_str as string).startsWith('[compressed')).toBe(true)
    expect((args.new_str as string).startsWith('[compressed')).toBe(true)
    expect(args.operation).toBe('str_replace')
  })

  it('works together with pruneOlderToolResults to compress both args and results', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '1', name: 'editFile', args: { path: 'a.ts', content: big } }]
      },
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '1', name: 'editFile', result: { content: 'y'.repeat(4000) } }
        ]),
        toolResults: [{ callId: '1', name: 'editFile', result: { content: 'y'.repeat(4000) } }]
      },
      { role: 'user', content: 'continue' },
      // Second assistant turn — this one is the "most recent" and stays intact.
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: '2', name: 'editFile', args: { path: 'b.ts', content: big } }]
      },
      {
        role: 'tool',
        content: JSON.stringify([
          { callId: '2', name: 'editFile', result: { content: 'z'.repeat(2000) } }
        ]),
        toolResults: [{ callId: '2', name: 'editFile', result: { content: 'z'.repeat(2000) } }]
      }
    ]
    const argPruned = pruneOlderToolCallArgs(messages)
    const resultPruned = pruneOlderToolResults(argPruned)
    expect(resultPruned.length).toBe(5) // No eviction — only compression.

    // First turn (index 0): args compressed, result truncated (it's older)
    const oldArgs = resultPruned[0].toolCalls?.[0].args as Record<string, unknown>
    expect((oldArgs.content as string).startsWith('[compressed')).toBe(true)
    const oldResult = resultPruned[1].toolResults?.[0].result as Record<string, unknown>
    expect(oldResult.truncated).toBe(true)

    // Second turn (index 3): args and result stay intact (it's the most recent)
    const newArgs = resultPruned[3].toolCalls?.[0].args as Record<string, unknown>
    expect(newArgs.content).toBe(big)
    const newResult = resultPruned[4].toolResults?.[0].result as Record<string, unknown>
    expect(newResult.truncated).toBeUndefined()
  })
})
