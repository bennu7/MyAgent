import { describe, expect, it, vi } from 'vitest'
import type { AgentExecutionContext } from '../runtime'
import { RawResultStore } from '../compaction/raw-result-store'

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      run: vi.fn().mockReturnValue({ changes: 1 })
    })
  }
}))

vi.mock('../../services/token-manager', () => ({
  tokenManager: {
    getModelContextLimit: vi.fn().mockReturnValue(128_000),
    getTokenBudget: vi.fn().mockReturnValue(120_000)
  }
}))

vi.mock('../budget', () => ({
  trimMessagesToBudget: vi.fn((messages) => messages)
}))

vi.mock('../llm', () => ({
  buildWebResearchFallbackAnswer: vi.fn().mockReturnValue(''),
  emitReasoningPart: vi.fn(),
  streamFinalResponse: vi.fn().mockResolvedValue(undefined),
  saveAssistantRunAndEmitEnd: vi.fn()
}))

vi.mock('../../logger', () => ({
  logAgentCompletion: vi.fn()
}))

vi.mock('./session', () => ({
  agentSessionManager: {
    isCancelled: vi.fn().mockReturnValue(false)
  }
}))

vi.mock('../../providers/agentrouter-sanitize', () => ({
  stripDsml: vi.fn((value: string) => value)
}))

vi.mock('../governor', () => ({
  getCoverageSummary: vi.fn(),
  getUnresolvedTargets: vi.fn().mockReturnValue([]),
  formatCoverageNotice: vi.fn().mockReturnValue('')
}))

import { finalizeAgentExecution } from '../runtime/finalizer'

function createContext(
  taskType: AgentExecutionContext['toolGovernor']['taskType']
): AgentExecutionContext {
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
    totalUsage: { inputTokens: 0, outputTokens: 0 },
    messages: [],
    readRangeHistory: [],
    fullReadHistory: new Set(),
    writeHistory: [],
    locatedTargets: new Map(),
    searchHistory: [],
    toolGovernor: {
      taskType,
      metrics: {
        requestedCalls: 0,
        executedCalls: 0,
        skippedCalls: 0,
        cacheHits: 0,
        preventedBytes: 0,
        rawResultBytes: 0,
        contextResultBytes: 0,
        decisionsByReason: {},
        consecutiveCallsWithoutProgress: 0,
        progressEvents: {}
      },
      reflectionTriggered: false,
      supportingReadPaths: new Set(),
      skippedSupportingPaths: new Set()
    } as any,
    targetCoverage: [],
    rawResults: new RawResultStore()
  }
}

describe('finalizeAgentExecution', () => {
  it('does not prepend incomplete-write notice for codebase analysis', async () => {
    const context = createContext('codebase_analysis')

    const result = await finalizeAgentExecution({
      context,
      response: { text: 'Analisis selesai.' },
      tools: [],
      availableModels: [],
      generateWithFallback: vi.fn(),
      toolCallsToSave: [],
      forcedFinalSynthesis: false,
      responseAddedToMessages: false,
      executionStartTime: Date.now(),
      runId: 'run-1',
      projectId: 'project-1',
      sessionId: 'session-1',
      agentId: 'agent-1'
    })

    expect(result.response).toBe('Analisis selesai.')
    expect(result.response).not.toContain('Implementasi yang diminta belum selesai')
  })

  it('keeps incomplete-write notice for mutation tasks without writes', async () => {
    const context = createContext('targeted_edit')

    const result = await finalizeAgentExecution({
      context,
      response: { text: 'Belum ada perubahan.' },
      tools: [],
      availableModels: [],
      generateWithFallback: vi.fn(),
      toolCallsToSave: [],
      forcedFinalSynthesis: false,
      responseAddedToMessages: false,
      executionStartTime: Date.now(),
      runId: 'run-2',
      projectId: 'project-1',
      sessionId: 'session-1',
      agentId: 'agent-1'
    })

    expect(result.response).toContain('Implementasi yang diminta belum selesai')
    expect(result.response).toContain('Belum ada perubahan.')
  })
})
