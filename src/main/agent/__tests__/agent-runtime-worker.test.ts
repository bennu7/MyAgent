import { vi, describe, expect, it } from 'vitest'

// Mock database
let mockRuns: any[] = []
let mockToolCalls: any[] = []
let mockConversations: any[] = []

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockImplementation((query) => {
      if (
        query.includes('INSERT OR REPLACE INTO execution_runs') ||
        query.includes('INSERT INTO execution_runs')
      ) {
        return {
          run: vi
            .fn()
            .mockImplementation(
              (id, parent_run_id, session_id, project_id, agent_id, agent_tier, status) => {
                mockRuns.push({
                  id,
                  parent_run_id,
                  session_id,
                  project_id,
                  agent_id,
                  agent_tier,
                  status
                })
                return { changes: 1 }
              }
            )
        }
      }
      if (query.includes('UPDATE execution_runs SET status = ? WHERE id = ?')) {
        return {
          run: vi.fn().mockImplementation((status, id) => {
            const run = mockRuns.find((r) => r.id === id)
            if (run) run.status = status
            return { changes: 1 }
          })
        }
      }
      if (query.includes('SELECT system_prompt, tools FROM agents WHERE id = ?')) {
        return {
          get: vi.fn().mockReturnValue({
            system_prompt: 'Worker prompt',
            tools: JSON.stringify(['readFile', 'patchFile'])
          })
        }
      }
      return {
        get: vi.fn().mockReturnValue(undefined),
        all: vi.fn().mockReturnValue([]),
        run: vi.fn().mockReturnValue({ changes: 1 })
      }
    })
  }
}))

vi.mock('../../safe-storage', () => ({
  getApiKey: vi.fn().mockReturnValue('mock-api-key')
}))

vi.mock('../../logger', () => ({
  logAgentRequest: vi.fn(),
  logAgentError: vi.fn(),
  logAgentCompletion: vi.fn(),
  logAIResponse: vi.fn(),
  logToolCall: vi.fn(),
  logToolResult: vi.fn(),
  logToolGovernorMetrics: vi.fn(),
  logProviderAPICall: vi.fn(),
  logProviderAPIResponse: vi.fn()
}))

vi.mock('../../services/conversation-service', () => ({
  conversationService: {
    saveMessage: vi.fn().mockImplementation((payload) => {
      mockConversations.push(payload)
      return payload.messageId || 'mock-msg-id'
    }),
    loadHistory: vi.fn().mockReturnValue([]),
    saveAssistantRun: vi.fn().mockImplementation((payload) => {
      payload.toolCalls.forEach((tc: any) => mockToolCalls.push(tc))
      mockConversations.push({
        sessionId: payload.sessionId,
        projectId: payload.projectId,
        agentId: payload.agentId,
        role: 'assistant',
        content: payload.content,
        isArchived: payload.isArchived
      })
      return 'mock-assistant-id'
    })
  }
}))

vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: vi.fn().mockReturnValue([
      {
        name: 'readFile',
        description: 'Read a file',
        parameters: { type: 'object', properties: {} }
      },
      {
        name: 'patchFile',
        description: 'Apply a targeted file patch',
        parameters: { type: 'object', properties: {} }
      }
    ])
  }
}))

// Mock provider gateway
const mockProvider = {
  id: 'mock-provider',
  name: 'Mock Provider',
  isConfigured: () => true,
  listModels: async () => [{ id: 'mock-model', name: 'Mock Model' }],
  generate: vi.fn().mockResolvedValue({
    text: 'Worker output',
    finishReason: 'stop',
    usage: { inputTokens: 5, outputTokens: 8 }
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

import { agentRuntime } from '../agent-runtime'

describe('AgentRuntime Worker Isolation & DB Tracking (Phase 1C)', () => {
  it('successfully executes executeWorker and isolates context and logs runs', async () => {
    mockRuns = []
    mockToolCalls = []
    mockConversations = []

    const mockEmitter = { emit: vi.fn() }

    const result = await agentRuntime.executeWorker(mockEmitter, {
      agentId: 'executor-agent',
      prompt: 'Clean build artifacts',
      model: 'mock-model',
      projectId: 'proj-123',
      sessionId: 'sess-456',
      parentRunId: 'parent-run-789',
      agentTier: 'fast'
    })

    expect(result.success).toBe(true)
    expect(result.response).toContain(
      'Implementasi yang diminta belum selesai karena run berakhir sebelum ada operasi write yang berhasil.'
    )
    expect(result.response).toContain('Worker output')

    // 1. Verify execution run registration in DB
    expect(mockRuns.length).toBe(1)
    expect(mockRuns[0]).toEqual(
      expect.objectContaining({
        parent_run_id: 'parent-run-789',
        session_id: 'sess-456',
        project_id: 'proj-123',
        agent_id: 'executor-agent',
        agent_tier: 'fast',
        status: 'completed'
      })
    )

    // 2. Verify context isolation: check that user prompt was NOT saved to main conversations list
    const userMessages = mockConversations.filter((c) => c.role === 'user')
    expect(userMessages.length).toBe(0) // bypassed!

    // 3. Verify assistant message of worker was saved as archived (isArchived = true)
    const assistantMessage = mockConversations.find((c) => c.role === 'assistant')
    expect(assistantMessage).toBeDefined()
    expect(assistantMessage.isArchived).toBe(true)
  })
})
