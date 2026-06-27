import { describe, it, expect, vi } from 'vitest'
import type { AgentExecutionContext } from '../runtime/context'
import { RawResultStore } from '../compaction/raw-result-store'

// Mock db to avoid loading better-sqlite3 native binary
vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue({ safety_mode: 'autonomous', permissions: '{}' })
    })
  }
}))

// Mock checkpoint-manager to intercept saveCheckpoint calls
const mockSaveCheckpoint = vi.fn().mockResolvedValue('mock-ckpt-id')
vi.mock('../checkpoint/checkpoint-manager', () => ({
  checkpointManager: {
    saveCheckpoint: (...args: any[]) => mockSaveCheckpoint(...args)
  }
}))

import { saveCheckpointFromContext } from '../checkpoint/integration-helpers'

function createContext(): AgentExecutionContext {
  return {
    event: { emit: vi.fn() },
    agentId: 'executor-agent',
    prompt: 'test prompt',
    selectedModel: 'mock-model',
    projectId: 'test-project',
    messageId: 'msg-1',
    sessionId: 'session-1',
    maxSteps: 10,
    systemPrompt: 'system prompt',
    projectPath: '/test/path',
    useEnglishPrompt: false,
    providerId: 'gemini',
    steps: 1,
    stoppedReason: 'completed',
    fullResponse: '',
    webBudget: { rounds: 0, seenQueries: new Set(), seenUrls: new Set() },
    executedToolCalls: [],
    duplicateToolCallCount: 0,
    lastToolResultsForFallback: [],
    searchToolCount: 0,
    maxSearchQuota: 10,
    reasoningParts: [],
    reasoningChars: 0,
    reasoningSequence: 0,
    totalUsage: { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cacheCreationTokens: 0 },
    messages: [],
    readRangeHistory: [],
    fullReadHistory: new Set(),
    writeHistory: [],
    locatedTargets: new Map(),
    searchHistory: [],
    toolGovernor: {
      taskType: 'codebase_analysis',
      metrics: { progressEvents: {} }
    } as any,
    targetCoverage: [],
    rawResults: new RawResultStore()
  }
}

describe('saveCheckpointFromContext', () => {
  it('saves checkpoint when tool message is missing (cancellation mid-step)', async () => {
    const context = createContext()

    // Setup context messages to simulate cancellation before tool message is pushed
    context.messages = [
      { role: 'user', content: 'test prompt' },
      {
        role: 'assistant',
        content: 'thinking',
        toolCalls: [
          { id: 'c1', name: 'readFile', args: { path: 'file1.txt' } },
          { id: 'c2', name: 'writeFile', args: { path: 'file2.txt', content: 'hello' } }
        ]
      }
    ]

    // Simulate c1 finished successfully, c2 was cancelled
    context.rawResults.store('c1', 'readFile', { success: true, content: 'file content' })

    mockSaveCheckpoint.mockClear()
    const checkpointId = await saveCheckpointFromContext(context, 'cancelled')
    expect(checkpointId).toBe('mock-ckpt-id')

    expect(mockSaveCheckpoint).toHaveBeenCalledTimes(1)
    const savedData = mockSaveCheckpoint.mock.calls[0][0]

    expect(savedData.executedTools).toHaveLength(1)
    expect(savedData.executedTools[0].id).toBe('c1')
    expect(savedData.executedTools[0].status).toBe('success')

    expect(savedData.pendingTools).toHaveLength(1)
    expect(savedData.pendingTools[0].id).toBe('c2')
  })

  it('saves checkpoint when all tools in the last step finished but execution is cancelled in the next thinking phase', async () => {
    const context = createContext()

    // Setup context messages to simulate cancellation in the next thinking phase
    context.messages = [
      { role: 'user', content: 'test prompt' },
      {
        role: 'assistant',
        content: 'thinking',
        toolCalls: [{ id: 'c1', name: 'readFile', args: { path: 'file1.txt' } }]
      },
      {
        role: 'tool',
        content: '[{"callId":"c1","name":"readFile","result":{"success":true}}]',
        toolResults: [{ callId: 'c1', name: 'readFile', result: { success: true } }]
      }
    ]

    mockSaveCheckpoint.mockClear()
    const checkpointId = await saveCheckpointFromContext(context, 'cancelled')
    expect(checkpointId).toBe('mock-ckpt-id')

    expect(mockSaveCheckpoint).toHaveBeenCalledTimes(1)
    const savedData = mockSaveCheckpoint.mock.calls[0][0]

    expect(savedData.executedTools).toHaveLength(1)
    expect(savedData.executedTools[0].id).toBe('c1')
    expect(savedData.executedTools[0].status).toBe('success')

    expect(savedData.pendingTools).toHaveLength(0)
  })
})
