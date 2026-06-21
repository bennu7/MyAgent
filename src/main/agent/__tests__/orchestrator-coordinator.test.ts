import { vi, describe, expect, it, beforeEach } from 'vitest'
import { isTaskComplex, parseSubtasks, OrchestratorCoordinator } from '../multi-agent'

// Mock database
vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      run: vi.fn().mockReturnValue({ changes: 1 }),
      get: vi.fn().mockReturnValue(undefined),
      all: vi.fn().mockReturnValue([])
    }),
    transaction: vi.fn().mockImplementation((cb) => cb)
  }
}))

// Mock provider gateway
const mockGenerate = vi.fn()
const mockProvider = {
  id: 'mock-provider',
  name: 'Mock Provider',
  isConfigured: () => true,
  generate: mockGenerate
}

vi.mock('../../providers/provider-gateway', () => ({
  providerGateway: {
    getProviderForModel: () => mockProvider,
    setModelProviderMapping: () => {},
    getProvider: () => mockProvider,
    listProviders: () => [mockProvider]
  }
}))

vi.mock('../../services/system-prompt-service', () => ({
  buildResolvedToolGuidance: vi.fn().mockReturnValue(''),
  buildSystemPrompt: vi.fn().mockReturnValue({ systemPrompt: 'Mock System Prompt' })
}))

// Mock agentRuntime
const mockExecute = vi.fn().mockResolvedValue({
  success: true,
  response: 'Fallback Single Agent Response',
  usage: { inputTokens: 10, outputTokens: 10 }
})
const mockExecuteWorker = vi.fn().mockResolvedValue({
  success: true,
  response: 'Worker finished task',
  usage: { inputTokens: 8, outputTokens: 12 }
})

vi.mock('../agent-runtime', () => ({
  agentRuntime: {
    execute: mockExecute,
    executeWorker: mockExecuteWorker
  }
}))

describe('OrchestratorCoordinator unit and integration tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('isTaskComplex', () => {
    it('returns true for multi-agent keywords', () => {
      expect(isTaskComplex('Please use the multi-agent pipeline to solve this')).toBe(true)
      expect(isTaskComplex('Explain the orchestrator and worker roles')).toBe(true)
    })

    it('returns true for action verbs and step indicators when prompt is long', () => {
      const longComplexPrompt =
        'Tolong buatkan file helper baru di utils/math.ts dan kemudian buatkan unit testnya untuk memverifikasi fungsi pertambahan'
      expect(isTaskComplex(longComplexPrompt)).toBe(true)
    })

    it('returns false for simple short prompts', () => {
      expect(isTaskComplex('halo')).toBe(false)
      expect(isTaskComplex('create a file')).toBe(false)
      expect(isTaskComplex('what is 2 + 2?')).toBe(false)
    })
  })

  describe('parseSubtasks', () => {
    it('Layer 1: parses strict JSON block successfully', () => {
      const jsonText = `
Here is the plan:
\`\`\`json
[
  {
    "id": "task-1",
    "title": "Task One",
    "description": "First task description",
    "workerType": "research",
    "prompt": "Do first research"
  },
  {
    "id": "task-2",
    "title": "Task Two",
    "description": "Second task description",
    "workerType": "coder",
    "prompt": "Do code edit"
  }
]
\`\`\`
      `
      const parsed = parseSubtasks(jsonText)
      expect(parsed).toHaveLength(2)
      expect(parsed[0]).toEqual({
        id: 'task-1',
        title: 'Task One',
        description: 'First task description',
        workerType: 'research',
        prompt: 'Do first research',
        status: 'pending'
      })
      expect(parsed[1]).toEqual({
        id: 'task-2',
        title: 'Task Two',
        description: 'Second task description',
        workerType: 'coder',
        prompt: 'Do code edit',
        status: 'pending'
      })
    })

    it('Layer 2: parses loose regex list patterns', () => {
      const listText = `
Here is the plan:
- [ ] research: Task One description
Do first research
- [ ] coder: Task Two description
Do code edit
      `
      const parsed = parseSubtasks(listText)
      expect(parsed).toHaveLength(2)
      expect(parsed[0].title).toContain('research: Task One description')
      expect(parsed[0].workerType).toBe('research')
      expect(parsed[0].prompt).toBe('Do first research')

      expect(parsed[1].title).toContain('coder: Task Two description')
      expect(parsed[1].workerType).toBe('coder')
      expect(parsed[1].prompt).toBe('Do code edit')
    })

    it('Layer 3: falls back to empty list on parsing failure', () => {
      const invalidText = 'This is random text with no bullets or json'
      const parsed = parseSubtasks(invalidText)
      expect(parsed).toEqual([])
    })
  })

  describe('runPipeline', () => {
    it('executes workers and synthesizes result on successful decomposition', async () => {
      // Mock generate response for decomposition and synthesis
      mockGenerate
        .mockResolvedValueOnce({
          // First call: Decompose
          text: '```json\n[\n  {\n    "id": "task-1",\n    "title": "Task One",\n    "description": "First task",\n    "workerType": "research",\n    "prompt": "Do research"\n  }\n]\n```',
          usage: { inputTokens: 5, outputTokens: 10 }
        })
        .mockResolvedValueOnce({
          // Second call: Synthesize
          text: 'Synthesized final output text',
          usage: { inputTokens: 20, outputTokens: 15 }
        })

      const mockEmitter = {
        emit: vi.fn()
      }

      const coordinator = new OrchestratorCoordinator()
      const context = {
        event: mockEmitter as any,
        prompt: 'Do multi-agent work please',
        selectedModel: 'mock-model',
        messageId: 'user-msg-id',
        sessionId: 'session-123',
        projectId: 'project-456',
        agentId: 'executor-agent',
        maxSteps: 30
      }

      const result = await coordinator.runPipeline(context as any, [
        { name: 'mock-model', provider: 'mock' }
      ])

      expect(result.success).toBe(true)
      expect(result.response).toBe('Synthesized final output text')
      expect(result.usage.inputTokens).toBe(5 + 8 + 20) // decompose + worker + synthesize
      expect(result.usage.outputTokens).toBe(10 + 12 + 15)

      // Verify event emissions
      expect(mockEmitter.emit).toHaveBeenCalledWith(
        'agent:stream',
        expect.objectContaining({
          chunk: expect.stringContaining('Planner is formulating subtasks')
        })
      )
      expect(mockEmitter.emit).toHaveBeenCalledWith('agent:subtasks-decomposed', {
        messageId: 'user-msg-id',
        sessionId: 'session-123',
        subtasks: [
          {
            id: 'task-1',
            title: 'Task One',
            description: 'First task',
            workerType: 'research',
            status: 'pending'
          }
        ]
      })
      expect(mockEmitter.emit).toHaveBeenCalledWith('agent:subtask-status', {
        messageId: 'user-msg-id',
        sessionId: 'session-123',
        subtaskId: 'task-1',
        status: 'executing'
      })
      expect(mockEmitter.emit).toHaveBeenCalledWith('agent:subtask-status', {
        messageId: 'user-msg-id',
        sessionId: 'session-123',
        subtaskId: 'task-1',
        status: 'completed',
        result: 'Worker finished task'
      })

      // Verify executeWorker was called with worker prompt
      expect(mockExecuteWorker).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          agentId: 'research-worker',
          projectId: 'project-456',
          sessionId: 'session-123',
          parentRunId: 'user-msg-id'
        })
      )
    })

    it('falls back to single-agent mode (Layer 3 fallback) when parseSubtasks returns empty array', async () => {
      // Mock generate response for decomposition to fail JSON parsing
      mockGenerate.mockResolvedValueOnce({
        text: 'Decomposition failed to produce valid JSON or list',
        usage: { inputTokens: 5, outputTokens: 5 }
      })

      const mockEmitter = {
        emit: vi.fn()
      }

      const coordinator = new OrchestratorCoordinator()
      const context = {
        event: mockEmitter as any,
        prompt: 'Decomposition should fail here',
        selectedModel: 'mock-model',
        messageId: 'user-msg-id',
        sessionId: 'session-123',
        projectId: 'project-456',
        agentId: 'executor-agent',
        maxSteps: 30
      }

      const result = await coordinator.runPipeline(context as any, [
        { name: 'mock-model', provider: 'mock' }
      ])

      // Should fall back to single-agent execute
      expect(mockExecute).toHaveBeenCalledWith(
        mockEmitter,
        expect.objectContaining({
          agentId: 'executor-agent',
          prompt: 'Decomposition should fail here',
          model: 'mock-model',
          projectId: 'project-456',
          messageId: 'user-msg-id',
          sessionId: 'session-123'
        })
      )
      expect(result.response).toBe('Fallback Single Agent Response')
      expect(mockEmitter.emit).toHaveBeenCalledWith(
        'agent:stream',
        expect.objectContaining({
          chunk: expect.stringContaining(
            'Subtask decomposition failed. Falling back to single-agent mode'
          )
        })
      )
    })

    it('handles worker subtask failure, stops pipeline, and synthesizes partial response', async () => {
      // Mock decomposition
      mockGenerate.mockResolvedValueOnce({
        text: '```json\n[\n  {\n    "id": "task-1",\n    "title": "Task One",\n    "description": "First task",\n    "workerType": "research",\n    "prompt": "Do research"\n  },\n  {\n    "id": "task-2",\n    "title": "Task Two",\n    "description": "Second task",\n    "workerType": "coder",\n    "prompt": "Do code"\n  }\n]\n```',
        usage: { inputTokens: 5, outputTokens: 10 }
      })

      // Mock executeWorker to fail for Task One
      mockExecuteWorker.mockResolvedValueOnce({
        success: false,
        response: 'API quota exceeded',
        usage: { inputTokens: 1, outputTokens: 1 }
      })

      // Mock final synthesis
      mockGenerate.mockResolvedValueOnce({
        text: 'Synthesized failure summary',
        usage: { inputTokens: 10, outputTokens: 5 }
      })

      const mockEmitter = { emit: vi.fn() }
      const coordinator = new OrchestratorCoordinator()
      const context = {
        event: mockEmitter as any,
        prompt: 'Complex task with worker failure',
        selectedModel: 'mock-model',
        messageId: 'user-msg-id-fail',
        sessionId: 'session-123',
        projectId: 'project-456',
        agentId: 'executor-agent',
        maxSteps: 30
      }

      const result = await coordinator.runPipeline(context as any, [
        { name: 'mock-model', provider: 'mock' }
      ])

      expect(result.success).toBe(false) // Because one of the subtasks failed
      expect(result.response).toBe('Synthesized failure summary')
      expect(mockExecuteWorker).toHaveBeenCalledTimes(1) // Stopped after task-1 failed
    })

    it('handles synthesis failure completely and returns structured text fallback', async () => {
      // Mock decomposition
      mockGenerate.mockResolvedValueOnce({
        text: '```json\n[\n  {\n    "id": "task-1",\n    "title": "Task One",\n    "description": "First task",\n    "workerType": "research",\n    "prompt": "Do research"\n  }\n]\n```',
        usage: { inputTokens: 5, outputTokens: 10 }
      })

      // Mock worker success
      mockExecuteWorker.mockResolvedValueOnce({
        success: true,
        response: 'Worker success output',
        usage: { inputTokens: 2, outputTokens: 2 }
      })

      // Mock synthesis to throw an error
      mockGenerate.mockRejectedValueOnce(
        new Error('OpenCode API error: 422 - NO_VALID_RESPONSE_GENERATED')
      )

      const mockEmitter = { emit: vi.fn() }
      const coordinator = new OrchestratorCoordinator()
      const context = {
        event: mockEmitter as any,
        prompt: 'Complex task with synthesis failure',
        selectedModel: 'mock-model',
        messageId: 'user-msg-id-synth-fail',
        sessionId: 'session-123',
        projectId: 'project-456',
        agentId: 'executor-agent',
        maxSteps: 30
      }

      const result = await coordinator.runPipeline(context as any, [
        { name: 'mock-model', provider: 'mock' }
      ])

      expect(result.success).toBe(true) // Worker completed successfully
      expect(result.response).toContain('Here is the summary of the completed tasks:')
      expect(result.response).toContain('### Task One (completed)')
      expect(result.response).toContain('Worker success output')
    })
  })
})
