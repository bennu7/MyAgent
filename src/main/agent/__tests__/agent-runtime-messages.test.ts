import { describe, expect, it } from 'vitest'
import { trimMessagesToBudget } from '../message-budget'
import type { Message } from '../../providers/types'

describe('trimMessagesToBudget', () => {
  it('removes assistant tool calls together with their tool results', () => {
    const messages: Message[] = [
      {
        role: 'assistant',
        content: '',
        toolCalls: [{ id: 'call-1', name: 'readFile', args: { path: 'large.ts' } }],
        providerReasoning: {
          type: 'reasoning_content',
          content: 'x'.repeat(500)
        }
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
