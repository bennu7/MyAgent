import { vi, describe, expect, it } from 'vitest'

// Mock database to avoid better-sqlite3 native binary loading issues
vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue(undefined),
      all: vi.fn().mockReturnValue([]),
      run: vi.fn().mockReturnValue({ changes: 1 })
    })
  }
}))

// Mock safe storage
vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn().mockReturnValue('mock-api-key')
}))

// Mock services
vi.mock('../../services/conversation-service', () => ({
  conversationService: {
    saveMessage: vi.fn().mockReturnValue('mock-msg-id'),
    loadHistory: vi.fn().mockReturnValue([]),
    saveAssistantRun: vi.fn().mockReturnValue('mock-assistant-id')
  }
}))

vi.mock('../../services/system-prompt-service', () => ({
  buildResolvedToolGuidance: vi.fn().mockReturnValue(''),
  buildSystemPrompt: vi.fn().mockReturnValue({
    systemPrompt: 'System Prompt Test',
    projectPath: '/mock/project'
  })
}))

// Mock provider gateway inline to avoid hoisting dependency issues
vi.mock('../../providers/provider-gateway', () => {
  const mockProvider = {
    id: 'mock-provider',
    name: 'Mock Provider',
    isConfigured: () => true,
    listModels: async () => [{ id: 'mock-model', name: 'Mock Model' }],
    generate: async () => ({
      text: 'Mock Final Answer',
      finishReason: 'stop',
      usage: { inputTokens: 10, outputTokens: 20 }
    })
  }
  return {
    providerGateway: {
      getProviderForModel: () => mockProvider,
      setModelProviderMapping: () => {},
      getProvider: () => mockProvider,
      listProviders: () => [mockProvider]
    }
  }
})

// Mock tool registry
vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: vi.fn().mockReturnValue([])
  }
}))

import { agentRuntime } from '../'

describe('AgentRuntime Golden Test (Phase 1A: IPC Abstraction)', () => {
  it('produces identical event sequence using AgentEventEmitter', async () => {
    const events: Array<{ channel: string; payload: any }> = []
    const mockEmitter = {
      emit: (channel: string, payload: any) => {
        events.push({ channel, payload })
      }
    }

    const result = await agentRuntime.execute(mockEmitter, {
      agentId: 'mock-agent',
      prompt: 'Hello agent!',
      model: 'mock-model',
      projectId: 'mock-project',
      messageId: 'mock-message-id',
      sessionId: 'mock-session-id',
      maxSteps: 5
    })

    expect(result.success).toBe(true)
    expect(result.response).toBe('Mock Final Answer')

    // Verify event flow: stream start, stream chunk(s), stream end
    const eventTypes = events.map((e) => e.channel)
    expect(eventTypes).toContain('agent:stream')
    expect(eventTypes).toContain('agent:stream-end')

    const streamEndEvent = events.find((e) => e.channel === 'agent:stream-end')
    expect(streamEndEvent?.payload).toEqual(
      expect.objectContaining({
        messageId: 'mock-message-id',
        assistantId: 'mock-assistant-id',
        sessionId: 'mock-session-id',
        steps: 0
      })
    )
  })
})
