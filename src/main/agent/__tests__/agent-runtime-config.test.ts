import { vi, describe, expect, it } from 'vitest'

// Mock database to simulate different agent row values
let mockAgentRow: any = null
let mockAppSettings: Record<string, string> = {}

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockImplementation((query) => {
      if (query.includes('FROM agents WHERE id = ?')) {
        return {
          get: vi.fn().mockImplementation(() => mockAgentRow),
          run: vi.fn().mockReturnValue({ changes: 1 })
        }
      }
      return {
        get: vi.fn().mockImplementation((param) => {
          if (query.includes('multi-agent-enabled')) {
            const val = mockAppSettings['multi-agent-enabled']
            return val !== undefined ? { value: val } : undefined
          }
          if (query.includes('auto-route-enabled')) {
            const val = mockAppSettings['auto-route-enabled']
            return val !== undefined ? { value: val } : undefined
          }
          if (query.includes('vision-fallback-enabled')) {
            const val = mockAppSettings['vision-fallback-enabled']
            return val !== undefined ? { value: val } : undefined
          }
          if (typeof param === 'string' && mockAppSettings[param] !== undefined) {
            return { value: mockAppSettings[param] }
          }
          return undefined
        }),
        all: vi.fn().mockReturnValue([]),
        run: vi.fn().mockReturnValue({ changes: 1 })
      }
    })
  }
}))

const mockRunPipeline = vi.fn().mockResolvedValue({
  success: true,
  response: 'Mock Orchestrator Response',
  usage: { inputTokens: 5, outputTokens: 5 }
})

vi.mock('../orchestrator-coordinator', () => ({
  isTaskComplex: (p: string) => p.includes('complex') || p.includes('buatkan'),
  orchestratorCoordinator: {
    runPipeline: mockRunPipeline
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

// Mock provider gateway
const mockProvider = {
  id: 'mock-provider',
  name: 'Mock Provider',
  isConfigured: () => true,
  listModels: async () => [{ id: 'mock-model', name: 'Mock Model' }],
  generate: vi.fn().mockResolvedValue({
    text: 'Mock Response',
    finishReason: 'stop',
    usage: { inputTokens: 10, outputTokens: 20 }
  })
}

vi.mock('../../providers/provider-gateway', () => ({
  providerGateway: {
    getProviderForModel: () => mockProvider,
    setModelProviderMapping: () => {},
    getProvider: () => mockProvider,
    listProviders: () => [mockProvider]
  }
}))

// Mock tool registry
vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: vi.fn().mockReturnValue([
      { name: 'readFile', description: 'Read a file', parameters: {} },
      { name: 'listFiles', description: 'List files', parameters: {} },
      { name: 'terminal_exec', description: 'Exec terminal', parameters: {} }
    ])
  }
}))

import { agentRuntime } from '../agent-runtime'
import { buildSystemPrompt } from '../../services/system-prompt-service'
import * as messageHelpers from '../message-helpers'
import { requiresPermission } from '../../tools/tool-categories'

// Mock buildSystemPrompt to inspect what prompt is built
vi.mock('../../services/system-prompt-service', () => {
  const original = vi.importActual('../../services/system-prompt-service')
  return {
    ...original,
    buildSystemPrompt: vi
      .fn()
      .mockImplementation((_projectId, _providerId, _sessionId, customSystemPrompt) => {
        return {
          systemPrompt: customSystemPrompt ? `CUSTOM: ${customSystemPrompt}` : 'DEFAULT PROMPT',
          projectPath: '/mock/project'
        }
      })
  }
})

describe('AgentRuntime Config Activation (Phase 1B)', () => {
  it('filters tools based on agents.tools JSON config', async () => {
    // Set mock agent row with limited tools
    mockAgentRow = {
      id: 'custom-agent',
      name: 'Custom Agent',
      model: 'mock-model',
      role: 'executor',
      system_prompt: 'You are a coder',
      tools: JSON.stringify(['readFile', 'listFiles']),
      safety_mode: 'approval'
    }

    const mockEmitter = { emit: vi.fn() }
    const prepareMessagesSpy = vi.spyOn(messageHelpers, 'prepareMessagesWithinBudget')

    await agentRuntime.execute(mockEmitter, {
      agentId: 'custom-agent',
      prompt: 'Test tools config',
      model: 'mock-model',
      messageId: 'msg-id',
      sessionId: 'session-id'
    })

    // Verify prepareMessagesWithinBudget was called with filtered tools
    expect(prepareMessagesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        tools: expect.arrayContaining([
          expect.objectContaining({ name: 'readFile' }),
          expect.objectContaining({ name: 'listFiles' })
        ])
      })
    )

    // Ensure it doesn't contain other tools like executeCommand or terminal_exec
    const passedTools = prepareMessagesSpy.mock.calls[0][0].tools
    const toolNames = passedTools.map((t: any) => t.name)
    expect(toolNames).toContain('readFile')
    expect(toolNames).toContain('listFiles')
    expect(toolNames).not.toContain('terminal_exec')

    prepareMessagesSpy.mockRestore()
  })

  it('uses custom system prompt from database', async () => {
    mockAgentRow = {
      id: 'custom-agent',
      name: 'Custom Agent',
      model: 'mock-model',
      role: 'executor',
      system_prompt: 'This is my super custom prompt',
      tools: null,
      safety_mode: 'approval'
    }

    const mockEmitter = { emit: vi.fn() }

    await agentRuntime.execute(mockEmitter, {
      agentId: 'custom-agent',
      prompt: 'Test prompt config',
      model: 'mock-model',
      messageId: 'msg-id',
      sessionId: 'session-id'
    })

    // buildSystemPrompt should receive our custom prompt and prepend CUSTOM: (per mock)
    expect(buildSystemPrompt).toHaveBeenCalledWith(
      undefined,
      'mock-provider',
      'session-id',
      'This is my super custom prompt'
    )
  })

  it('does not require permission for write and terminal tools in autonomous mode', () => {
    expect(requiresPermission('write', 'autonomous')).toBe(false)
    expect(requiresPermission('terminal', 'autonomous')).toBe(false)
    expect(requiresPermission('delete', 'autonomous')).toBe(false)

    // approval mode should require permissions
    expect(requiresPermission('write', 'approval')).toBe(true)
    expect(requiresPermission('terminal', 'approval')).toBe(true)
    expect(requiresPermission('delete', 'approval')).toBe(true)
  })

  describe('Multi-Agent Toggle Config', () => {
    it('runs through orchestrator coordinator when prompt is complex and multi-agent-enabled is true', async () => {
      mockAppSettings['multi-agent-enabled'] = 'true'
      mockAgentRow = {
        id: 'executor-agent',
        name: 'Executor',
        model: 'mock-model',
        role: 'executor',
        system_prompt: 'You are an executor',
        tools: null,
        safety_mode: 'approval'
      }

      const mockEmitter = { emit: vi.fn() }
      mockRunPipeline.mockClear()

      const result = await agentRuntime.execute(mockEmitter, {
        agentId: 'executor-agent',
        prompt: 'This is a complex prompt that triggers decomposition',
        model: 'mock-model',
        messageId: 'msg-id-complex-true',
        sessionId: 'session-id'
      })

      expect(mockRunPipeline).toHaveBeenCalledTimes(1)
      expect(result.response).toBe('Mock Orchestrator Response')
    })

    it('bypasses orchestrator coordinator (runs single-agent mode) when prompt is complex and multi-agent-enabled is false', async () => {
      mockAppSettings['multi-agent-enabled'] = 'false'
      mockAgentRow = {
        id: 'executor-agent',
        name: 'Executor',
        model: 'mock-model',
        role: 'executor',
        system_prompt: 'You are an executor',
        tools: null,
        safety_mode: 'approval'
      }

      const mockEmitter = { emit: vi.fn() }
      mockRunPipeline.mockClear()

      const result = await agentRuntime.execute(mockEmitter, {
        agentId: 'executor-agent',
        prompt: 'This is a complex prompt that triggers decomposition',
        model: 'mock-model',
        messageId: 'msg-id-complex-false',
        sessionId: 'session-id'
      })

      expect(mockRunPipeline).not.toHaveBeenCalled()
      expect(result.response).toBe('Mock Response') // Returns the single agent response instead
    })
  })
})
