import { trimMessagesToBudget, pruneOlderToolResults } from '../message-budget'
import type { Message } from '../../providers/types'

describe('trimMessagesToBudget', () => {
  it('removes assistant tool calls together with their tool results', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call-1', name: 'readFile', args: { path: 'large.ts' } }],
        providerReasoning: 'x'.repeat(500)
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
    const secondResult = processed[2].toolResults?.[0].result as any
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
