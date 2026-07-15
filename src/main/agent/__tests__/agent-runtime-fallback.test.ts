import { vi, describe, expect, it, beforeEach } from 'vitest'
import { hostHealthTracker } from '../model'

let mockFallbackModel = 'fallback-model-id'
const mockAgentRow = { system_prompt: 'mock system prompt', tools: '[]' }

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockImplementation((query) => {
      return {
        get: vi.fn().mockImplementation(() => {
          if (query.includes("WHERE key = 'general-fallback-model'")) {
            return { value: mockFallbackModel }
          }
          if (query.includes('FROM agents WHERE id = ?')) {
            return mockAgentRow
          }
          if (query.includes('auto-route-enabled')) {
            return { value: 'false' }
          }
          if (query.includes('app_settings')) {
            return undefined
          }
          return undefined
        }),
        run: vi.fn().mockReturnValue({ changes: 1 }),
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

const mockPrimaryProvider = {
  id: 'primary-provider',
  name: 'Primary Provider',
  isConfigured: () => true,
  generate: vi.fn().mockImplementation(async () => {
    throw new Error('Primary API general connection error')
  })
}

const mockFallbackProvider = {
  id: 'fallback-provider',
  name: 'Fallback Provider',
  isConfigured: () => true,
  generate: vi.fn().mockResolvedValue({
    text: 'Hello from fallback model!',
    finishReason: 'stop',
    usage: { inputTokens: 10, outputTokens: 20 }
  })
}

vi.mock('../../providers/provider-gateway', () => ({
  providerGateway: {
    getProviderForModel: vi.fn().mockImplementation((modelName) => {
      if (modelName === 'primary-model') {
        return mockPrimaryProvider
      }
      if (modelName === 'fallback-model-id') {
        return mockFallbackProvider
      }
      return mockPrimaryProvider
    }),
    setModelProviderMapping: () => {},
    getProvider: vi.fn().mockImplementation((id) => {
      if (id === 'fallback-provider') {
        return mockFallbackProvider
      }
      return mockPrimaryProvider
    }),
    listProviders: () => [mockPrimaryProvider, mockFallbackProvider]
  }
}))

vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: vi.fn().mockReturnValue([])
  }
}))

vi.mock('../llm/message-helpers', () => ({
  loadAvailableModels: vi.fn().mockResolvedValue([
    { id: 'primary-model', name: 'Primary Model', type: 'text' },
    { id: 'fallback-model-id', name: 'Fallback Model', type: 'text' }
  ]),
  prepareMessagesWithinBudget: vi.fn().mockImplementation(async ({ prompt }) => {
    return [{ role: 'user', content: prompt }]
  })
}))

import { agentRuntime } from '../'

describe('AgentRuntime General Fallback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockFallbackModel = 'fallback-model-id'
    hostHealthTracker.clearHistory('primary-provider')
    hostHealthTracker.clearHistory('fallback-provider')
  })

  it('triggers fallback to fallback-model-id when primary provider is unhealthy', async () => {
    // Record 3 failures to make primary provider unhealthy (since less than 3 calls is considered healthy by default)
    hostHealthTracker.recordCall('primary-provider', 500, false)
    hostHealthTracker.recordCall('primary-provider', 500, false)
    hostHealthTracker.recordCall('primary-provider', 500, false)

    expect(hostHealthTracker.isHostHealthy('primary-provider')).toBe(false)

    // Call execution
    const mockEvent = { emit: vi.fn() }
    const result = await agentRuntime.execute(mockEvent, {
      agentId: 'executor-agent',
      prompt: 'Test prompt for fallback',
      model: 'primary-model',
      messageId: 'msg-123',
      sessionId: 'sess-123',
      projectId: 'proj-123'
    })

    // Fallback provider generate should have been called
    expect(mockFallbackProvider.generate).toHaveBeenCalled()
    expect(result.success).toBe(true)
    expect(result.response).toBe('Hello from fallback model!')
  })

  it('does not trigger fallback if host is healthy (propagates error)', async () => {
    // Host is healthy because we have no failure history recorded
    expect(hostHealthTracker.isHostHealthy('primary-provider')).toBe(true)

    const mockEvent = { emit: vi.fn() }
    await expect(
      agentRuntime.execute(mockEvent, {
        agentId: 'executor-agent',
        prompt: 'Test prompt for fallback',
        model: 'primary-model',
        messageId: 'msg-123',
        sessionId: 'sess-123',
        projectId: 'proj-123'
      })
    ).rejects.toThrow('Primary API general connection error')
  })

  it('does not trigger fallback if fallback provider is the same as the unhealthy provider', async () => {
    mockFallbackModel = 'primary-model'

    hostHealthTracker.recordCall('primary-provider', 500, false)
    hostHealthTracker.recordCall('primary-provider', 500, false)
    hostHealthTracker.recordCall('primary-provider', 500, false)

    expect(hostHealthTracker.isHostHealthy('primary-provider')).toBe(false)

    const mockEvent = { emit: vi.fn() }
    await expect(
      agentRuntime.execute(mockEvent, {
        agentId: 'executor-agent',
        prompt: 'Test prompt for fallback',
        model: 'primary-model',
        messageId: 'msg-123',
        sessionId: 'sess-123',
        projectId: 'proj-123'
      })
    ).rejects.toThrow('Primary API general connection error')
  })
})
