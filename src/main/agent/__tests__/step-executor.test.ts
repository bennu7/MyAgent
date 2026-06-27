import { describe, expect, it, vi } from 'vitest'
import type { AgentExecutionContext } from '../runtime/context'
import { RawResultStore } from '../compaction/raw-result-store'

const mockDispatchToolCalls = vi.fn()

vi.mock('../execution/tool-dispatch', () => ({
  dispatchToolCalls: (...args: any[]) => mockDispatchToolCalls(...args)
}))

vi.mock('../budget', () => ({
  isWebToolName: vi.fn().mockReturnValue(false),
  dedupeToolCallsInResponse: vi.fn((toolCalls) => toolCalls),
  trimMessagesToBudget: vi.fn((messages) => messages)
}))

vi.mock('../llm', () => ({
  emitReasoningPart: vi.fn()
}))

vi.mock('../../services/token-manager', () => ({
  tokenManager: {
    getModelContextLimit: vi.fn().mockReturnValue(128_000),
    getTokenBudget: vi.fn().mockReturnValue(120_000)
  }
}))

vi.mock('../../logger', () => ({
  logAIResponse: vi.fn()
}))

vi.mock('../runtime', () => ({
  agentSessionManager: {
    isCancelled: vi.fn().mockReturnValue(false)
  }
}))

import { executeSingleAgentStep } from '../execution/step-executor'

function createContext(): AgentExecutionContext {
  return {
    event: { emit: vi.fn() },
    agentId: 'agent-1',
    prompt: 'prompt',
    selectedModel: 'mock-model',
    projectId: 'project-1',
    messageId: 'message-1',
    sessionId: 'session-1',
    maxSteps: 10,
    systemPrompt: 'system',
    projectPath: '/tmp/project',
    useEnglishPrompt: false,
    providerId: 'mock-provider',
    steps: 0,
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
    availableToolNames: new Set(['gitStatus', 'gitDiff']),
    rawResults: new RawResultStore()
  }
}

describe('executeSingleAgentStep', () => {
  it('preserves total_tool_limit stop reason when synthesis is forced', async () => {
    mockDispatchToolCalls.mockResolvedValue({
      toolResults: [],
      toolCallsToSave: [],
      forceWebSynthesis: false,
      forcedSynthesisByWebResearch: false,
      forceFinalSynthesis: true,
      forcedFinalSynthesisReason: 'total_tool_limit'
    })

    const context = createContext()
    const result = await executeSingleAgentStep({
      context,
      response: {
        text: 'partial',
        toolCalls: [{ id: '1', name: 'readFile', args: { path: 'a' } }]
      },
      tools: [],
      availableModels: [],
      maxSteps: 10,
      generateWithFallback: vi.fn()
    })

    expect(result.shouldBreak).toBe(true)
    expect(result.forcedFinalSynthesis).toBe(true)
    expect(context.stoppedReason).toBe('total_tool_limit')
  })
})
