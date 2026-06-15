import { vi, describe, expect, it } from 'vitest'
import type { Message } from '../types'

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockImplementation(() => ({
      get: vi.fn().mockReturnValue(undefined),
      all: vi.fn().mockReturnValue([]),
      run: vi.fn().mockReturnValue({ changes: 1 })
    }))
  }
}))

vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn().mockReturnValue('mock-api-key')
}))

import { messageToGeminiContent } from '../gemini-provider'
import { messageToOpenAIMessages } from '../openai-provider'
import { messageToOpenRouterMessages } from '../openrouter-provider'
import { messageToAgentRouterMessages } from '../agentrouter-provider'
import { messageToOpenCodeMessage } from '../opencode-provider'

describe('Multimodal Mapping Tests', () => {
  const multimodalMessage: Message = {
    role: 'user',
    content: 'Hello, what is in this image?',
    contentParts: [
      { type: 'text', text: 'Hello, what is in this image?' },
      {
        type: 'image',
        mimeType: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      }
    ]
  }

  it('correctly maps user message with images to Gemini Content', () => {
    const result = messageToGeminiContent(multimodalMessage)
    expect(result.role).toBe('user')
    expect(result.parts).toBeDefined()
    expect(result.parts!.length).toBe(2)
    expect(result.parts![0]).toEqual({ text: 'Hello, what is in this image?' })
    expect(result.parts![1]).toEqual({
      inlineData: {
        mimeType: 'image/png',
        data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      }
    })
  })

  it('correctly maps user message with images to OpenAI Chat Completion formats', () => {
    const result = messageToOpenAIMessages(multimodalMessage)
    expect(result).toHaveLength(1)
    const openAiMsg = result[0]
    expect(openAiMsg.role).toBe('user')
    expect(Array.isArray(openAiMsg.content)).toBe(true)
    const contentParts = openAiMsg.content as any[]
    expect(contentParts).toHaveLength(2)
    expect(contentParts[0]).toEqual({ type: 'text', text: 'Hello, what is in this image?' })
    expect(contentParts[1]).toEqual({
      type: 'image_url',
      image_url: {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      }
    })
  })

  it('correctly maps user message with images to OpenRouter request formats', () => {
    const result = messageToOpenRouterMessages(multimodalMessage)
    expect(result).toHaveLength(1)
    const openRouterMsg = result[0]
    expect(openRouterMsg.role).toBe('user')
    expect(Array.isArray(openRouterMsg.content)).toBe(true)
    const contentParts = openRouterMsg.content as any[]
    expect(contentParts).toHaveLength(2)
    expect(contentParts[0]).toEqual({ type: 'text', text: 'Hello, what is in this image?' })
    expect(openRouterMsg.content).toContainEqual({
      type: 'image_url',
      image_url: {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      }
    })
  })

  it('correctly maps user message with images to AgentRouter formats (without sanitization trigger)', () => {
    const result = messageToAgentRouterMessages(multimodalMessage)
    expect(result).toHaveLength(1)
    const agentRouterMsg = result[0]
    expect(agentRouterMsg.role).toBe('user')
    expect(Array.isArray(agentRouterMsg.content)).toBe(true)
    const contentParts = agentRouterMsg.content as any[]
    expect(contentParts).toHaveLength(2)
    expect(contentParts[0]).toEqual({ type: 'text', text: 'Hello, what is in this image?' })
    expect(contentParts[1]).toEqual({
      type: 'image_url',
      image_url: {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      }
    })
  })

  it('correctly triggers WAF sanitization and forces Indonesian response in AgentRouter contentParts', () => {
    const sanitizedMsg: Message = {
      role: 'user',
      content: 'kamu sebagai asisten',
      contentParts: [
        { type: 'text', text: 'kamu sebagai asisten' },
        {
          type: 'image',
          mimeType: 'image/png',
          data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
        }
      ]
    }
    const result = messageToAgentRouterMessages(sanitizedMsg)
    const agentRouterMsg = result[0]
    const contentParts = agentRouterMsg.content as any[]
    expect(contentParts[0]).toEqual({
      type: 'text',
      text: 'you as asisten (please use Indonesian language for your response)'
    })
  })

  it('correctly maps user message with images to OpenCode format', () => {
    const result = messageToOpenCodeMessage(multimodalMessage)
    expect(result.role).toBe('user')
    expect(Array.isArray(result.content)).toBe(true)
    const contentParts = result.content as any[]
    expect(contentParts).toHaveLength(2)
    expect(contentParts[0]).toEqual({ type: 'text', text: 'Hello, what is in this image?' })
    expect(contentParts[1]).toEqual({
      type: 'image_url',
      image_url: {
        url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      }
    })
  })
})
