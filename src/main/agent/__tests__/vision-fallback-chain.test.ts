import { vi, describe, expect, it, beforeEach } from 'vitest'
import { Message } from '../../providers/types'

// Mock database
let mockEnabledSetting = 'true'
let mockModel1 = 'model-vision-1'
let mockModel2 = 'model-vision-2'
let mockTimeoutMs = '500'

// Mock database cache
const mockCache = new Map<string, string>()

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockImplementation((query) => {
      return {
        get: vi.fn().mockImplementation((...args) => {
          if (query.includes('vision-fallback-enabled')) {
            return { value: mockEnabledSetting }
          }
          if (query.includes('vision-fallback-model-1')) {
            return { value: mockModel1 }
          }
          if (query.includes('vision-fallback-model-2')) {
            return { value: mockModel2 }
          }
          if (query.includes('vision-fallback-model-3')) {
            return { value: '' }
          }
          if (query.includes('vision-fallback-timeout-ms')) {
            return { value: mockTimeoutMs }
          }
          if (query.includes('FROM agents WHERE id = ?')) {
            return { system_prompt: 'mock prompt', tools: '[]' }
          }
          if (query.includes('auto-route-enabled')) {
            return { value: 'false' }
          }
          if (query.includes('FROM image_description_cache')) {
            const hash = args[0]
            const modelId = args[1]
            const key = `${hash}:${modelId}`
            if (mockCache.has(key)) {
              return { description: mockCache.get(key) }
            }
            return undefined
          }
          return undefined
        }),
        run: vi.fn().mockImplementation((...args) => {
          if (query.includes('image_description_cache')) {
            const hash = args[0]
            const modelId = args[1]
            const desc = args[2]
            mockCache.set(`${hash}:${modelId}`, desc)
          }
          return { changes: 1 }
        }),
        all: vi.fn().mockReturnValue([])
      }
    })
  }
}))

vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn().mockReturnValue('mock-api-key')
}))

vi.mock('../../services/conversation-service', () => ({
  conversationService: {
    saveMessage: vi.fn().mockReturnValue('mock-msg-id'),
    loadHistory: vi.fn().mockReturnValue([]),
    saveAssistantRun: vi.fn().mockReturnValue('mock-assistant-id')
  }
}))

// Mock provider gateway to route models to mock providers
const mockTextProvider = {
  id: 'mock-text-provider',
  name: 'Mock Text Provider',
  isConfigured: () => true,
  generate: vi.fn().mockResolvedValue({
    text: 'Main Text Response',
    finishReason: 'stop'
  })
}

const mockVisionProvider1 = {
  id: 'mock-vision-provider-1',
  name: 'Mock Vision Provider 1',
  isConfigured: () => true,
  generate: vi.fn().mockImplementation(async ({ model }) => {
    if (model === 'model-vision-1-fail') {
      throw new Error('API failure')
    }
    if (model === 'model-vision-1-timeout') {
      await new Promise((resolve) => setTimeout(resolve, 1000))
    }
    return {
      text: 'Description from Model 1',
      finishReason: 'stop'
    }
  })
}

const mockVisionProvider2 = {
  id: 'mock-vision-provider-2',
  name: 'Mock Vision Provider 2',
  isConfigured: () => true,
  generate: vi.fn().mockResolvedValue({
    text: 'Description from Model 2',
    finishReason: 'stop'
  })
}

vi.mock('../../providers/provider-gateway', () => ({
  providerGateway: {
    getProviderForModel: vi.fn().mockImplementation((modelName) => {
      if (
        modelName === 'model-vision-1' ||
        modelName === 'model-vision-1-fail' ||
        modelName === 'model-vision-1-timeout'
      ) {
        return mockVisionProvider1
      }
      if (modelName === 'model-vision-2') {
        return mockVisionProvider2
      }
      return mockTextProvider
    }),
    setModelProviderMapping: () => {},
    getProvider: vi.fn().mockImplementation((id) => {
      if (id === 'vision-provider-1') {
        return mockVisionProvider1
      }
      if (id === 'vision-provider-2') {
        return mockVisionProvider2
      }
      return mockTextProvider
    }),
    listProviders: () => [mockTextProvider]
  }
}))

vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: vi.fn().mockReturnValue([])
  }
}))

// Mock message-helpers loadAvailableModels and prepareMessagesWithinBudget
vi.mock('../llm/message-helpers', () => ({
  loadAvailableModels: vi.fn().mockResolvedValue([
    { id: 'text-model-only', name: 'text-model-only', type: 'text' },
    { id: 'model-vision-1', name: 'model-vision-1', type: 'vision' },
    { id: 'model-vision-2', name: 'model-vision-2', type: 'vision' }
  ]),
  prepareMessagesWithinBudget: vi.fn().mockImplementation(async ({ prompt, images }) => {
    const userMessage: Message = { role: 'user', content: prompt }
    if (images && images.length > 0) {
      userMessage.contentParts = [
        { type: 'text', text: prompt },
        ...images.map((img: any) => ({
          type: 'image' as const,
          mimeType: img.mimeType,
          data: img.data
        }))
      ]
    }
    return [userMessage]
  })
}))

import { agentRuntime } from '../'

describe('Vision Fallback Chain', () => {
  beforeEach(() => {
    mockCache.clear()
  })

  it('triggers fallback and successfully describes the image using Model 1', async () => {
    mockEnabledSetting = 'true'
    mockModel1 = 'model-vision-1'
    mockModel2 = 'model-vision-2'

    mockTextProvider.generate.mockClear()
    mockVisionProvider1.generate.mockClear()

    await agentRuntime.execute(null, {
      agentId: 'executor-agent',
      model: 'text-model-only', // text-only model triggers fallback
      prompt: 'Describe this image',
      messageId: 'msg-123',
      sessionId: 'sess-123',
      projectId: 'proj-123',
      images: [{ mimeType: 'image/png', data: 'fakebase64', fileName: 'test.png' }]
    })

    // Vision model 1 should have been called
    expect(mockVisionProvider1.generate).toHaveBeenCalled()
    // Main text provider should have been called
    expect(mockTextProvider.generate).toHaveBeenCalled()

    // The main provider messages should NOT contain base64 image data because it was stripped
    const callArgs = mockTextProvider.generate.mock.calls[0][0]
    expect(callArgs.messages[0].contentParts).toBeUndefined()
    // The description should have been appended to the prompt
    expect(callArgs.messages[0].content).toContain('[Image Analysis Context]')
    expect(callArgs.messages[0].content).toContain('Description from Model 1')
    expect(callArgs.messages[0].content).toContain('Describe this image')
  })

  it('tries Model 2 if Model 1 fails', async () => {
    mockEnabledSetting = 'true'
    mockModel1 = 'model-vision-1-fail'
    mockModel2 = 'model-vision-2'

    mockTextProvider.generate.mockClear()
    mockVisionProvider2.generate.mockClear()

    await agentRuntime.execute(null, {
      agentId: 'executor-agent',
      model: 'text-model-only',
      prompt: 'Describe this image',
      messageId: 'msg-123',
      sessionId: 'sess-123',
      projectId: 'proj-123',
      images: [{ mimeType: 'image/png', data: 'fakebase64', fileName: 'test.png' }]
    })

    // Vision model 2 should have been called and succeeded
    expect(mockVisionProvider2.generate).toHaveBeenCalled()
    // Main text provider should have been called
    expect(mockTextProvider.generate).toHaveBeenCalled()

    const callArgs = mockTextProvider.generate.mock.calls[0][0]
    expect(callArgs.messages[0].content).toContain('Description from Model 2')
  })

  it('tries Model 2 if Model 1 times out', async () => {
    mockEnabledSetting = 'true'
    mockModel1 = 'model-vision-1-timeout'
    mockModel2 = 'model-vision-2'
    mockTimeoutMs = '100' // 100ms timeout triggers timeout easily

    mockTextProvider.generate.mockClear()
    mockVisionProvider2.generate.mockClear()

    await agentRuntime.execute(null, {
      agentId: 'executor-agent',
      model: 'text-model-only',
      prompt: 'Describe this image',
      messageId: 'msg-123',
      sessionId: 'sess-123',
      projectId: 'proj-123',
      images: [{ mimeType: 'image/png', data: 'fakebase64', fileName: 'test.png' }]
    })

    expect(mockVisionProvider2.generate).toHaveBeenCalled()
    expect(mockTextProvider.generate).toHaveBeenCalled()

    const callArgs = mockTextProvider.generate.mock.calls[0][0]
    expect(callArgs.messages[0].content).toContain('Description from Model 2')
  })

  it('hits cache instead of calling the provider if description exists in cache', async () => {
    mockEnabledSetting = 'true'
    mockModel1 = 'model-vision-1'
    mockModel2 = 'model-vision-2'

    // Seed the cache in mock db
    const { createHash } = await import('crypto')
    const buffer = Buffer.from('fakebase64', 'base64')
    const sha256Hash = createHash('sha256').update(buffer).digest('hex')
    const key = `${sha256Hash}:model-vision-1`
    mockCache.set(key, 'Cached description of the image')

    mockTextProvider.generate.mockClear()
    mockVisionProvider1.generate.mockClear()

    await agentRuntime.execute(null, {
      agentId: 'executor-agent',
      model: 'text-model-only',
      prompt: 'Describe this image',
      messageId: 'msg-124',
      sessionId: 'sess-123',
      projectId: 'proj-123',
      images: [{ mimeType: 'image/png', data: 'fakebase64', fileName: 'test.png' }]
    })

    // Vision provider 1 should NOT have been called because of cache hit
    expect(mockVisionProvider1.generate).not.toHaveBeenCalled()
    // Main text provider should have been called
    expect(mockTextProvider.generate).toHaveBeenCalled()

    const callArgs = mockTextProvider.generate.mock.calls[0][0]
    expect(callArgs.messages[0].content).toContain('[Image Analysis Context]')
    expect(callArgs.messages[0].content).toContain('Cached description of the image')
  })
})
