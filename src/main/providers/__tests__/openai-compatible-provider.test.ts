import { vi, describe, expect, it } from 'vitest'

vi.mock('../../db', () => ({
  default: {}
}))

import {
  buildOpenAICompatibleChatUrl,
  messageToOpenAICompatibleMessages
} from '../openai-compatible-provider'

describe('buildOpenAICompatibleChatUrl', () => {
  it('normalizes trailing slashes before appending chat completions path', () => {
    expect(buildOpenAICompatibleChatUrl('https://api.example.com/openai/v1///')).toBe(
      'https://api.example.com/openai/v1/chat/completions'
    )
  })
})

describe('messageToOpenAICompatibleMessages', () => {
  it('maps tool results to OpenAI-compatible tool messages', () => {
    expect(
      messageToOpenAICompatibleMessages({
        role: 'tool',
        content: '',
        toolResults: [{ callId: 'call-1', name: 'readFile', result: { ok: true } }]
      })
    ).toEqual([
      {
        role: 'tool',
        content: '{"ok":true}',
        tool_call_id: 'call-1'
      }
    ])
  })
})
