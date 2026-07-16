import { vi, describe, expect, it, beforeEach } from 'vitest'
import { canRunToolCallInParallel, dispatchToolCalls } from '../execution'
import { createToolGovernorState } from '../governor'
import { RawResultStore } from '../compaction/raw-result-store'
import type { AgentExecutionContext } from '../runtime'
import type { ToolCall } from '../../providers/types'
import { discoverTargetEntries } from '../governor'

// Mock database
vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockImplementation((query: string) => {
      return {
        get: vi.fn().mockImplementation(() => {
          if (query.includes('FROM agents WHERE id = ?')) {
            return {
              safety_mode: 'autonomous',
              permissions: JSON.stringify({ terminal: true, write: true, delete: true })
            }
          }
          if (query.includes('FROM mcp_servers') && query.includes('enabled')) {
            return { enabled: 1 }
          }
          if (query.includes('mcp-enabled-context7')) {
            return { value: 'true' }
          }
          return undefined
        }),
        all: vi.fn().mockReturnValue([]),
        run: vi.fn().mockReturnValue({ changes: 1 })
      }
    })
  }
}))

// Mock logger
vi.mock('../../logger', () => ({
  logToolCall: vi.fn(),
  logToolResult: vi.fn(),
  logToolGovernorMetrics: vi.fn()
}))

// Mock terminal safety
vi.mock('../../terminal/terminal-safety', () => ({
  classifyCommand: vi.fn().mockReturnValue({ safety: 'safe' })
}))

// Mock agent session
vi.mock('../agent-session', () => ({
  agentSessionManager: {
    isCancelled: vi.fn().mockReturnValue(false)
  }
}))

// Mock tool registry to return successful execution responses by default
const mockExecute = vi.fn()
vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    execute: (...args: any[]) => mockExecute(...args),
    list: vi.fn().mockReturnValue([])
  }
}))

describe('Agent Tool Call Hygiene & Redundancy Controls (Phase 3A)', () => {
  let context: AgentExecutionContext

  const createMockContext = (overrides = {}): AgentExecutionContext => {
    return {
      event: { emit: vi.fn() },
      agentId: 'test-agent',
      prompt: 'test prompt',
      selectedModel: 'test-model',
      messageId: 'test-message-id',
      maxSteps: 10,
      systemPrompt: 'test system prompt',
      projectPath: '/mock/project',
      useEnglishPrompt: true,
      providerId: 'gemini',
      steps: 1,
      stoppedReason: 'completed',
      fullResponse: '',
      webBudget: {
        rounds: 0,
        seenQueries: new Set(),
        seenUrls: new Set()
      },
      executedToolCalls: [],
      duplicateToolCallCount: 0,
      lastToolResultsForFallback: [],
      searchToolCount: 0,
      maxSearchQuota: 10,
      reasoningParts: [],
      reasoningChars: 0,
      reasoningSequence: 1,
      totalUsage: { inputTokens: 0, outputTokens: 0, cachedReadTokens: 0, cacheCreationTokens: 0 },
      messages: [],
      readRangeHistory: [],
      fullReadHistory: new Set(),
      writeHistory: [],
      locatedTargets: new Map(),
      searchHistory: [],
      toolGovernor: createToolGovernorState(12),
      targetCoverage: [],
      rawResults: new RawResultStore(),
      ...overrides
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    context = createMockContext()
    mockExecute.mockResolvedValue({ success: true })
  })

  describe('Mutation sequencing policy', () => {
    it('keeps local mutation tools out of the parallel execution batch', () => {
      expect(canRunToolCallInParallel('readFile')).toBe(true)
      expect(canRunToolCallInParallel('webResearch')).toBe(true)
      expect(canRunToolCallInParallel('context7_query_docs')).toBe(true)
      expect(canRunToolCallInParallel('terminal_read_output')).toBe(false)

      expect(canRunToolCallInParallel('createFile')).toBe(false)
      expect(canRunToolCallInParallel('createFolder')).toBe(false)
      expect(canRunToolCallInParallel('createFolders')).toBe(false)
      expect(canRunToolCallInParallel('createFiles')).toBe(false)
      expect(canRunToolCallInParallel('patchFile')).toBe(false)
      expect(canRunToolCallInParallel('moveFile')).toBe(false)
      expect(canRunToolCallInParallel('deleteFile')).toBe(false)
      expect(canRunToolCallInParallel('deleteFolder')).toBe(false)
    })
  })

  describe('Bounded file analysis controls', () => {
    it('forces synthesis after explicit file targets are fully read and redundant reads continue', async () => {
      context = createMockContext({
        maxSearchQuota: 4,
        toolGovernor: createToolGovernorState(3, 'bounded_file_analysis'),
        availableToolNames: new Set(['readFile', 'readFileLines', 'grepFile'])
      })
      discoverTargetEntries(
        context.targetCoverage,
        [
          { path: 'src/a.ts', obligation: 'required', source: 'explicit_prompt' },
          { path: 'src/b.ts', obligation: 'required', source: 'explicit_prompt' }
        ],
        0
      )
      mockExecute.mockImplementation(async (_name: string, args: Record<string, unknown>) => ({
        content: `content for ${args.path}`,
        path: `/mock/project/${args.path}`
      }))

      await dispatchToolCalls(context, [
        { id: 'read-a', name: 'readFile', args: { path: 'src/a.ts' } },
        { id: 'read-b', name: 'readFile', args: { path: 'src/b.ts' } }
      ])

      const result = await dispatchToolCalls(context, [
        {
          id: 'lines-a',
          name: 'readFileLines',
          args: { path: 'src/a.ts', startLine: 1, endLine: 20 }
        },
        {
          id: 'lines-b',
          name: 'readFileLines',
          args: { path: 'src/b.ts', startLine: 1, endLine: 20 }
        }
      ])

      expect(result.forceFinalSynthesis).toBe(true)
      expect(result.forcedFinalSynthesisReason).toBe('bounded_scope_complete')
      expect(
        result.toolResults.some((entry) => entry.result?.reason === 'bounded_scope_complete')
      ).toBe(true)
    })

    it('blocks terminal_exec file-analysis commands instead of using shell as a read fallback', async () => {
      context = createMockContext({
        availableToolNames: new Set(['readFile', 'readFileLines', 'grepFile', 'terminal_exec'])
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'cat-file',
          name: 'terminal_exec',
          args: { command: 'cat src/app/components/login/login.component.ts' }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'terminal_file_analysis_blocked'
      })
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('blocks repeated terminal_exec commands from the same timeout family', async () => {
      context = createMockContext({
        availableToolNames: new Set(['terminal_exec']),
        lastToolResultsForFallback: [
          {
            name: 'terminal_exec',
            result: {
              timedOut: true,
              command: 'cd packages/frontend && npm run build 2>&1 | head -50'
            }
          }
        ]
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'retry-build',
          name: 'terminal_exec',
          args: { command: 'cd /mock/project/packages/frontend && npm run build 2>&1' }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'terminal_timeout_family_blocked'
      })
      expect(result.forceFinalSynthesis).toBe(true)
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('blocks terminal_read_output immediately after terminal_exec returned output', async () => {
      context = createMockContext({
        availableToolNames: new Set(['terminal_read_output']),
        lastToolResultsForFallback: [
          {
            name: 'terminal_exec',
            result: {
              commandId: 'cmd-1',
              command: 'npm run build',
              output: 'build failed'
            }
          }
        ]
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'read-output',
          name: 'terminal_read_output',
          args: { sessionId: 'session-1' }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'terminal_read_after_exec_blocked'
      })
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('records timed-out terminal_exec as failed and forces final synthesis', async () => {
      context = createMockContext({
        projectId: 'project-1',
        availableToolNames: new Set(['terminal_exec'])
      })
      mockExecute.mockResolvedValue({
        success: false,
        timedOut: true,
        command: 'npm run build',
        output: ''
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'build-timeout',
          name: 'terminal_exec',
          args: { command: 'npm run build', timeout: 30000 }
        }
      ])

      expect(result.forceFinalSynthesis).toBe(true)
      expect(result.toolCallsToSave[0].status).toBe('failed')
      expect(result.toolResults[0].result).toMatchObject({
        success: false,
        timedOut: true
      })
    })

    it('caps long verification command timeouts before execution', async () => {
      context = createMockContext({
        availableToolNames: new Set(['terminal_exec'])
      })

      await dispatchToolCalls(context, [
        {
          id: 'long-test',
          name: 'terminal_exec',
          args: { command: 'npx vitest run --reporter=verbose', timeout: 120000 }
        }
      ])

      expect(mockExecute).toHaveBeenCalledWith(
        'terminal_exec',
        { command: 'npx vitest run --reporter=verbose', timeout: 30000 },
        expect.any(Object)
      )
    })

    it('blocks terminal filesystem mutation when native filesystem tools are available', async () => {
      context = createMockContext({
        availableToolNames: new Set(['terminal_exec', 'deleteFolder', 'deleteFile', 'moveFile'])
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'rm-rf',
          name: 'terminal_exec',
          args: {
            command: 'cd /mock/project && rm -rf src prisma tests public docs 2>&1',
            timeout: 10000
          }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'terminal_filesystem_mutation_blocked'
      })
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('forces synthesis after terminal scaffold conflicts', async () => {
      context = createMockContext({
        availableToolNames: new Set(['terminal_exec'])
      })
      mockExecute.mockResolvedValue({
        success: false,
        failureKind: 'scaffold_directory_conflict',
        error: 'Scaffold command failed because the target directory contains conflicting files.',
        command: 'npx create-next-app@latest .',
        output: 'The directory contains files that could conflict: .workspace/'
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'scaffold',
          name: 'terminal_exec',
          args: { command: 'npx create-next-app@latest .', timeout: 30000 }
        }
      ])

      expect(result.forceFinalSynthesis).toBe(true)
      expect(result.toolResults[0].result).toMatchObject({
        success: false,
        failureKind: 'scaffold_directory_conflict'
      })
    })

    it('allows a small evidence-driven import read after explicit targets are inspected', async () => {
      context = createMockContext({
        prompt:
          'analisa @[src/app/components/login/login.component.ts] lalu trace import service login nya',
        maxSearchQuota: 3,
        toolGovernor: createToolGovernorState(3, 'bounded_file_analysis'),
        availableToolNames: new Set(['readFile', 'readFileLines', 'grepFile'])
      })
      discoverTargetEntries(
        context.targetCoverage,
        [{ path: 'src/app/components/login/login.component.ts', obligation: 'required' }],
        0
      )
      mockExecute.mockImplementation(async (_name: string, args: Record<string, unknown>) => ({
        content: `content for ${args.path}`,
        path: `/mock/project/${args.path}`
      }))

      await dispatchToolCalls(context, [
        {
          id: 'read-login',
          name: 'readFile',
          args: { path: 'src/app/components/login/login.component.ts' }
        }
      ])

      const result = await dispatchToolCalls(context, [
        {
          id: 'read-auth-service',
          name: 'readFile',
          args: { path: 'src/app/services/authentication.service.ts' }
        }
      ])

      expect(result.forceFinalSynthesis).toBe(false)
      expect(result.toolResults[0].result).toMatchObject({
        path: '/mock/project/src/app/services/authentication.service.ts'
      })
    })

    it('blocks external reads after bounded targets are inspected when no import intent exists', async () => {
      context = createMockContext({
        prompt: 'analisa @[src/app/components/login/login.component.ts] role static dpp?',
        maxSearchQuota: 3,
        toolGovernor: createToolGovernorState(3, 'bounded_file_analysis'),
        availableToolNames: new Set(['readFile', 'readFileLines', 'grepFile'])
      })
      discoverTargetEntries(
        context.targetCoverage,
        [{ path: 'src/app/components/login/login.component.ts', obligation: 'required' }],
        0
      )
      mockExecute.mockImplementation(async (_name: string, args: Record<string, unknown>) => ({
        content: `content for ${args.path}`,
        path: `/mock/project/${args.path}`
      }))

      await dispatchToolCalls(context, [
        {
          id: 'read-login',
          name: 'readFile',
          args: { path: 'src/app/components/login/login.component.ts' }
        }
      ])

      const result = await dispatchToolCalls(context, [
        {
          id: 'read-auth-service',
          name: 'readFile',
          args: { path: 'src/app/services/authentication.service.ts' }
        }
      ])

      expect(result.forceFinalSynthesis).toBe(true)
      expect(result.forcedFinalSynthesisReason).toBe('bounded_scope_complete')
      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'bounded_scope_complete_external_read'
      })
    })

    it('preserves full readFile content in bounded analysis so literal evidence is visible', async () => {
      context = createMockContext({
        prompt: 'analisa @[src/app/components/login/login.component.ts] role static dpp?',
        maxSearchQuota: 3,
        toolGovernor: createToolGovernorState(3, 'bounded_file_analysis'),
        availableToolNames: new Set(['readFile', 'readFileLines', 'grepFile'])
      })
      discoverTargetEntries(
        context.targetCoverage,
        [{ path: 'src/app/components/login/login.component.ts', obligation: 'required' }],
        0
      )
      const longPrefix = Array.from(
        { length: 40 },
        (_, index) => `const filler${index} = '${index}'`
      ).join('\n')
      mockExecute.mockResolvedValue({
        content: `${longPrefix}\nthis.loginForm = this.formBuilder.group({\n  role: 'dpp',\n});`,
        path: '/mock/project/src/app/components/login/login.component.ts'
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'read-login',
          name: 'readFile',
          args: { path: 'src/app/components/login/login.component.ts' }
        }
      ])

      expect(result.toolResults[0].result.content).toContain("role: 'dpp'")
      expect(result.toolResults[0].result.compacted).toBeUndefined()
    })
  })

  describe('Scope-aware search intent checks', () => {
    const searchRecord = {
      directory: 'src',
      pattern: 'api_key',
      matchedFiles: ['src/config.ts'],
      step: 1,
      scopeIntent: 'primary' as const,
      resultIntent: 'files_only' as const
    }

    it('skips a model-generated narrower search already covered by a successful search', async () => {
      context.projectId = 'test-project'
      context.searchHistory.push(searchRecord)

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: 'src/main',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'covered_by_search'
      })
      expect(result.toolCallsToSave[0].status).toBe('skipped')
      expect(context.event.emit).toHaveBeenCalledWith(
        'agent:tool-call-complete',
        expect.objectContaining({ status: 'skipped' })
      )
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('allows an explicit user-requested narrower search after a broader search', async () => {
      context.searchHistory.push(searchRecord)

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: 'src/main',
            scopeIntent: 'user_requested_repeat',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(result.toolResults[0].result.skipped).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('allows broad and explicit narrow searches in the same parallel batch', async () => {
      mockExecute
        .mockResolvedValueOnce({ files: ['src/main.ts'], pattern: 'API_KEY', count: 1 })
        .mockResolvedValueOnce({ files: ['src/main.ts'], pattern: 'API_KEY', count: 1 })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-root',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: '.',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        },
        {
          id: 'call-src',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: 'src',
            scopeIntent: 'user_requested_repeat',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(result.toolResults).toHaveLength(2)
      expect(result.toolResults.every((toolResult) => !toolResult.result.skipped)).toBe(true)
      expect(mockExecute).toHaveBeenCalledTimes(2)

      const followUp = await dispatchToolCalls(context, [
        {
          id: 'call-grep',
          name: 'grepFile',
          args: { path: 'src/main.ts', pattern: 'API_KEY', context_lines: 2 }
        }
      ])

      expect(followUp.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'search_result_sufficient'
      })
      expect(mockExecute).toHaveBeenCalledTimes(2)
    })

    it('allows the same pattern in a sibling directory', async () => {
      context.searchHistory.push({ ...searchRecord, directory: 'src/main' })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: 'src/renderer',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(result.toolResults[0].result.skipped).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('returns Indonesian skip guidance', async () => {
      context.useEnglishPrompt = false
      context.searchHistory.push(searchRecord)

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: 'src/main',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(result.toolResults[0].result.message).toContain('Pencarian ini dilewati')
    })
  })

  describe('Native git tool enforcement', () => {
    it('translates terminal git diff commands into native gitDiff execution', async () => {
      context.availableToolNames = new Set(['terminal_exec', 'gitDiff', 'gitStatus'])
      mockExecute.mockResolvedValueOnce({
        diff: 'M\tsrc/main/agent/runtime.ts\n',
        scope: 'unstaged',
        format: 'patch',
        paths: ['src/main/agent']
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-git-terminal',
          name: 'terminal_exec',
          args: { command: 'git diff -- src/main/agent' }
        }
      ])

      expect(mockExecute).toHaveBeenCalledWith(
        'gitDiff',
        { paths: ['src/main/agent'] },
        expect.anything()
      )
      expect(result.toolResults[0].name).toBe('gitDiff')
      expect(result.toolResults[0].result).toMatchObject({
        diff: 'M\tsrc/main/agent/runtime.ts\n',
        paths: ['src/main/agent']
      })
    })

    it('translates terminal git show commands into native gitShow execution', async () => {
      context.availableToolNames = new Set(['terminal_exec', 'gitShow'])
      mockExecute.mockResolvedValueOnce({
        show: 'commit content',
        ref: 'HEAD~1',
        format: 'patch',
        paths: ['src/main/agent']
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-git-show-terminal',
          name: 'terminal_exec',
          args: { command: 'git show HEAD~1 -- src/main/agent' }
        }
      ])

      expect(mockExecute).toHaveBeenCalledWith(
        'gitShow',
        { ref: 'HEAD~1', paths: ['src/main/agent'] },
        expect.anything()
      )
      expect(result.toolResults[0].name).toBe('gitShow')
      expect(result.toolResults[0].result).toMatchObject({
        show: 'commit content',
        ref: 'HEAD~1'
      })
    })

    it('translates compare-style git diff commands into native gitCompare execution', async () => {
      context.availableToolNames = new Set(['terminal_exec', 'gitDiff', 'gitCompare'])
      mockExecute.mockResolvedValueOnce({
        diff: 'M\tsrc/main/agent/runtime.ts\n',
        base: 'main',
        target: 'HEAD',
        comparisonMode: 'direct',
        format: 'patch',
        paths: ['src/main/agent']
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-git-compare-terminal',
          name: 'terminal_exec',
          args: { command: 'git diff main HEAD -- src/main/agent' }
        }
      ])

      expect(mockExecute).toHaveBeenCalledWith(
        'gitCompare',
        {
          base: 'main',
          target: 'HEAD',
          comparisonMode: 'direct',
          paths: ['src/main/agent']
        },
        expect.anything()
      )
      expect(result.toolResults[0].name).toBe('gitCompare')
      expect(result.toolResults[0].result).toMatchObject({
        diff: 'M\tsrc/main/agent/runtime.ts\n',
        base: 'main',
        target: 'HEAD'
      })
    })

    it('keeps blocking unsupported git terminal commands when native translation is not possible', async () => {
      context.availableToolNames = new Set(['terminal_exec', 'gitDiff'])

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-git-unsupported',
          name: 'terminal_exec',
          args: { command: 'git diff --color=always -- src/main/agent' }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'use_native_git_tool'
      })
      expect(mockExecute).not.toHaveBeenCalled()
    })
  })

  describe('Intent-aware listFiles coverage checks', () => {
    it('resolves structural paths against the focused root before execution', async () => {
      context.focusedRoot = 'scratch/tool-calls-test'
      mockExecute.mockResolvedValueOnce({ tree: 'focused tree', filePaths: [] })

      await dispatchToolCalls(context, [
        {
          id: 'call-tree',
          name: 'getProjectTree',
          args: { directory: 'src', max_depth: 5 }
        }
      ])

      expect(mockExecute).toHaveBeenCalledWith(
        'getProjectTree',
        expect.objectContaining({ directory: 'scratch/tool-calls-test/src' }),
        expect.anything()
      )
    })

    it('skips parent existence checks after a successful child write', async () => {
      context.focusedRoot = 'scratch/tool-calls-test'
      context.writeHistory.push({
        path: 'scratch/tool-calls-test/src/ARCHITECTURE-v4.md',
        toolName: 'createFile',
        success: true,
        step: 8
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-list',
          name: 'listFiles',
          args: { directory: 'src', purpose: 'existence_check' }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'write_result_sufficient'
      })
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('records root architecture files as supporting or optional and excludes directories', async () => {
      context.prompt =
        'Fokus pada scratch/tool-calls-test, analisis struktur project dan sebutkan src/services/ serta src/middleware/.'
      mockExecute.mockResolvedValueOnce({
        entries: [
          {
            name: 'README.md',
            type: 'file',
            path: '/mock/project/scratch/tool-calls-test/README.md'
          },
          {
            name: 'run-tests.ts',
            type: 'file',
            path: '/mock/project/scratch/tool-calls-test/run-tests.ts'
          },
          {
            name: 'src',
            type: 'directory',
            path: '/mock/project/scratch/tool-calls-test/src'
          }
        ]
      })

      await dispatchToolCalls(context, [
        {
          id: 'call-list',
          name: 'listFiles',
          args: { directory: 'scratch/tool-calls-test', purpose: 'structure' }
        }
      ])

      expect(context.targetCoverage).toEqual([
        expect.objectContaining({
          path: 'scratch/tool-calls-test/README.md',
          obligation: 'supporting',
          source: 'structural_listing'
        }),
        expect.objectContaining({
          path: 'scratch/tool-calls-test/run-tests.ts',
          obligation: 'optional',
          source: 'structural_listing'
        })
      ])
      expect(context.targetCoverage.some((target) => target.path.endsWith('/src'))).toBe(false)
    })

    it('blocks search_followup inside a directory already covered by successful searchCode', async () => {
      context.searchHistory.push({
        directory: 'src',
        pattern: 'deprecated_api',
        matchedFiles: ['src/run-tests.ts', 'src/docs/test-scenarios.md'],
        step: 1,
        scopeIntent: 'primary',
        resultIntent: 'files_only'
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'listFiles',
          args: { directory: 'src/auth', purpose: 'search_followup' }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'covered_by_search'
      })
      expect(mockExecute).not.toHaveBeenCalled()
      expect(context.searchToolCount).toBe(0)
      expect(context.duplicateToolCallCount).toBe(0)
      expect(context.executedToolCalls).toEqual([])

      const repeatedResult = await dispatchToolCalls(context, [
        {
          id: 'call-2',
          name: 'listFiles',
          args: { directory: 'src/auth', purpose: 'search_followup' }
        }
      ])

      expect(repeatedResult.toolResults[0].result.reason).toBe('covered_by_search')
      expect(context.duplicateToolCallCount).toBe(0)
    })

    it.each(['structure', 'existence_check'])(
      'allows %s purpose after searchCode covered the directory',
      async (purpose) => {
        context.searchHistory.push({
          directory: 'src',
          pattern: 'deprecated_api',
          matchedFiles: ['src/main.ts'],
          step: 1,
          scopeIntent: 'primary',
          resultIntent: 'files_only'
        })

        const result = await dispatchToolCalls(context, [
          {
            id: 'call-1',
            name: 'listFiles',
            args: { directory: 'src', purpose }
          }
        ])

        expect(result.toolResults[0].result.error).toBeUndefined()
        expect(mockExecute).toHaveBeenCalledTimes(1)
      }
    )

    it('allows search_followup in a sibling directory with a similar path prefix', async () => {
      context.searchHistory.push({
        directory: 'src/app',
        pattern: 'deprecated_api',
        matchedFiles: ['src/app/main.ts'],
        step: 1,
        scopeIntent: 'primary',
        resultIntent: 'files_only'
      })

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'listFiles',
          args: { directory: 'src/application', purpose: 'search_followup' }
        }
      ])

      expect(result.toolResults[0].result.error).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('records a successful empty search so repeated searches can still be skipped', async () => {
      mockExecute.mockResolvedValueOnce({ files: [], pattern: 'missing', count: 0 })

      await dispatchToolCalls(context, [
        {
          id: 'call-search',
          name: 'searchCode',
          args: {
            directory: 'src',
            pattern: 'missing',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(context.searchHistory).toHaveLength(1)
      expect(context.searchHistory[0].matchedFiles).toEqual([])
    })

    it('records successful searchCode coverage and blocks a later follow-up listing', async () => {
      mockExecute.mockResolvedValueOnce({
        files: ['src/main.ts'],
        pattern: 'deprecated_api',
        count: 1
      })

      await dispatchToolCalls(context, [
        {
          id: 'call-search',
          name: 'searchCode',
          args: {
            directory: 'src',
            pattern: 'deprecated_api',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(context.searchHistory).toEqual([
        {
          directory: 'src',
          pattern: 'deprecated_api',
          matchedFiles: ['src/main.ts'],
          step: 2,
          scopeIntent: 'primary',
          resultIntent: 'files_only'
        }
      ])

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-list',
          name: 'listFiles',
          args: { directory: 'src/services', purpose: 'search_followup' }
        }
      ])

      expect(result.toolResults.at(-1)?.result.reason).toBe('covered_by_search')
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })
  })

  describe('Task-aware reflection and write budget reservation', () => {
    it('defers supporting architecture reads until required targets are inspected', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'
      discoverTargetEntries(
        context.targetCoverage,
        [{ path: 'scratch/tool-calls-test/src/services/api.ts', obligation: 'required' }],
        1
      )

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-support',
          name: 'readFile',
          args: { path: 'scratch/tool-calls-test/README.md' }
        }
      ])

      expect(result.toolResults[0].result.reason).toBe('required_targets_first')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('skips low-priority supporting files during architecture analysis', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-support',
          name: 'readFile',
          args: { path: 'scratch/tool-calls-test/src/auth/session.ts' }
        }
      ])

      expect(result.toolResults[0].result.reason).toBe('low_priority_supporting_context')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('caps architecture supporting context at five unique normal-priority files', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'
      // Pre-fill the budget with normal-priority files (package.json, tsconfig,
      // schema/model/constant). High-priority files are exempt from the budget.
      for (const path of [
        'scratch/tool-calls-test/package.json',
        'scratch/tool-calls-test/tsconfig.json',
        'scratch/tool-calls-test/src/schema.ts',
        'scratch/tool-calls-test/src/model.ts',
        'scratch/tool-calls-test/src/constant.ts'
      ]) {
        context.toolGovernor.supportingReadPaths.add(path)
      }

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-support',
          name: 'readFile',
          args: { path: 'scratch/tool-calls-test/tsconfig.base.json' }
        }
      ])

      expect(result.toolResults[0].result.reason).toBe('supporting_context_budget_exhausted')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('skips architecture supporting-read cap when disableQuotaLimits is enabled', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'
      context.disableQuotaLimits = true
      for (const path of [
        'scratch/tool-calls-test/package.json',
        'scratch/tool-calls-test/tsconfig.json',
        'scratch/tool-calls-test/src/schema.ts',
        'scratch/tool-calls-test/src/model.ts',
        'scratch/tool-calls-test/src/constant.ts'
      ]) {
        context.toolGovernor.supportingReadPaths.add(path)
      }

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-support',
          name: 'readFile',
          args: { path: 'scratch/tool-calls-test/tsconfig.base.json' }
        }
      ])

      expect(result.toolResults[0].result.reason).not.toBe('supporting_context_budget_exhausted')
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('allows README even after the supporting budget is full', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'
      for (const path of [
        'scratch/tool-calls-test/package.json',
        'scratch/tool-calls-test/tsconfig.json',
        'scratch/tool-calls-test/src/schema.ts',
        'scratch/tool-calls-test/src/model.ts',
        'scratch/tool-calls-test/src/constant.ts'
      ]) {
        context.toolGovernor.supportingReadPaths.add(path)
      }

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-readme',
          name: 'readFile',
          args: { path: 'scratch/tool-calls-test/README.md' }
        }
      ])

      // README is high-signal: it must execute and must not be blocked by budget.
      expect(result.toolResults[0].result.reason).not.toBe('supporting_context_budget_exhausted')
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('does not let high-signal reads consume the normal-priority budget', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'

      // Five high-priority reads arrive first; none should occupy a budget slot.
      await dispatchToolCalls(context, [
        { id: 'h1', name: 'readFile', args: { path: 'scratch/tool-calls-test/src/index.ts' } }
      ])
      await dispatchToolCalls(context, [
        { id: 'h2', name: 'readFile', args: { path: 'scratch/tool-calls-test/src/config.ts' } }
      ])
      await dispatchToolCalls(context, [
        { id: 'h3', name: 'readFile', args: { path: 'scratch/tool-calls-test/types.ts' } }
      ])
      await dispatchToolCalls(context, [
        { id: 'h4', name: 'readFile', args: { path: 'scratch/tool-calls-test/processor.ts' } }
      ])

      expect(context.toolGovernor.supportingReadPaths.size).toBe(0)

      // A later README still passes because high reads never used the budget.
      const result = await dispatchToolCalls(context, [
        { id: 'h5', name: 'readFile', args: { path: 'scratch/tool-calls-test/README.md' } }
      ])
      expect(result.toolResults[0].result.reason).not.toBe('supporting_context_budget_exhausted')
    })

    it('rejects a re-request of an already-deferred low-priority path', async () => {
      context.prompt = 'Analisis arsitektur project dan dokumentasikan hasilnya.'
      context.focusedRoot = 'scratch/tool-calls-test'
      context.toolGovernor.taskType = 'codebase_analysis'

      const firstSkip = await dispatchToolCalls(context, [
        {
          id: 'read-low',
          name: 'readFile',
          args: { path: 'scratch/tool-calls-test/src/auth/jwt.ts' }
        }
      ])
      expect(firstSkip.toolResults[0].result.reason).toBe('low_priority_supporting_context')
      expect(
        context.toolGovernor.skippedSupportingPaths.has('scratch/tool-calls-test/src/auth/jwt.ts')
      ).toBe(true)

      // The model tries to re-enter through grepFile for the same path.
      const secondSkip = await dispatchToolCalls(context, [
        {
          id: 'grep-low',
          name: 'grepFile',
          args: {
            path: 'scratch/tool-calls-test/src/auth/jwt.ts',
            pattern: 'export|function|class|interface|import'
          }
        }
      ])
      expect(secondSkip.toolResults[0].result.reason).toBe('low_priority_supporting_context')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('requires rankFilesBySize before other inspection tools in large_file_audit', async () => {
      context.toolGovernor.taskType = 'large_file_audit'

      const result = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'getFileOutline', args: { path: 'src/main.ts' } }
      ])

      expect(result.toolResults[0].result.reason).toBe('large_file_audit_rank_first')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('blocks readFile on ranked files at or above 600 lines in large_file_audit', async () => {
      context.toolGovernor.taskType = 'large_file_audit'
      context.toolGovernor.largeFileAuditRankingComplete = true
      context.toolGovernor.largeFileAuditRankedFiles = [{ path: 'src/main/ipc.ts', lines: 963 }]

      const result = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/main/ipc.ts' } }
      ])

      expect(result.toolResults[0].result.reason).toBe('large_file_audit_read_blocked')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('limits getFileOutline to the top ranked files in large_file_audit', async () => {
      context.toolGovernor.taskType = 'large_file_audit'
      context.toolGovernor.largeFileAuditRankingComplete = true
      context.toolGovernor.largeFileAuditRankedFiles = [
        { path: 'src/a.ts', lines: 900 },
        { path: 'src/b.ts', lines: 800 },
        { path: 'src/c.ts', lines: 700 },
        { path: 'src/d.ts', lines: 600 },
        { path: 'src/e.ts', lines: 500 },
        { path: 'src/f.ts', lines: 450 }
      ]

      const result = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'getFileOutline', args: { path: 'src/f.ts' } }
      ])

      expect(result.toolResults[0].result.reason).toBe('large_file_audit_outline_scope')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('records ranking metadata after rankFilesBySize succeeds', async () => {
      context.toolGovernor.taskType = 'large_file_audit'
      mockExecute.mockResolvedValueOnce({
        directory: 'src',
        large_files: [{ path: 'src/big.ts', lines: 900 }]
      })

      await dispatchToolCalls(context, [
        { id: 'call-1', name: 'rankFilesBySize', args: { directory: 'src' } }
      ])

      expect(context.toolGovernor.largeFileAuditRankingComplete).toBe(true)
      expect(context.toolGovernor.largeFileAuditRankedFiles).toEqual([
        { path: 'src/big.ts', lines: 900 }
      ])
    })

    it('records per-step dropped calls beyond the batch cap', async () => {
      context.toolGovernor.taskType = 'codebase_analysis'

      const overflowCalls: ToolCall[] = Array.from({ length: 8 }, (_, index) => ({
        id: `call-${index}`,
        name: 'readFile',
        args: { path: `scratch/tool-calls-test/src/services/svc-${index}.ts` }
      }))

      await dispatchToolCalls(context, overflowCalls)

      // 8 requested, cap is 6 -> 2 dropped by the per-step limit.
      expect(context.toolGovernor.metrics.requestedCalls).toBe(8)
      expect(context.toolGovernor.metrics.perStepDroppedCalls).toBe(2)
    })

    it('raises the per-step cap to 12 when disableQuotaLimits is enabled', async () => {
      context.toolGovernor.taskType = 'codebase_analysis'
      context.disableQuotaLimits = true

      const overflowCalls: ToolCall[] = Array.from({ length: 8 }, (_, index) => ({
        id: `call-${index}`,
        name: 'readFile',
        args: { path: `scratch/tool-calls-test/src/services/svc-${index}.ts` }
      }))

      await dispatchToolCalls(context, overflowCalls)

      expect(context.toolGovernor.metrics.requestedCalls).toBe(8)
      expect(context.toolGovernor.metrics.perStepDroppedCalls).toBe(0)
      expect(mockExecute).toHaveBeenCalledTimes(8)
    })

    it('calculates reflection thresholds from required targets only', async () => {
      context.toolGovernor.taskType = 'large_refactor'
      context.searchToolCount = 6
      discoverTargetEntries(
        context.targetCoverage,
        [
          { path: 'src/services/api.ts', obligation: 'required' },
          { path: 'src/middleware/auth.ts', obligation: 'required' },
          ...Array.from({ length: 10 }, (_, index) => ({
            path: `docs/support-${index}.md`,
            obligation: 'supporting' as const,
            source: 'structural_listing' as const
          }))
        ],
        1
      )

      const result = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/services/api.ts' } }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'reflection_required'
      })
    })

    it('defers the seventh read in an action task for one reflection', async () => {
      context.toolGovernor.taskType = 'large_refactor'
      context.searchToolCount = 6

      const result = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/service.ts' } }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'reflection_required'
      })
      expect(context.toolGovernor.reflectionTriggered).toBe(true)
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('allows one additional read batch after reflection', async () => {
      context.toolGovernor.taskType = 'large_refactor'
      context.toolGovernor.reflectionTriggered = true
      context.searchToolCount = 6

      await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/service.ts' } }
      ])

      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('blocks further reads at the hard ceiling before the first write', async () => {
      context.toolGovernor.taskType = 'large_refactor'
      context.toolGovernor.reflectionTriggered = true
      context.searchToolCount = 8

      const result = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/service.ts' } }
      ])

      expect(result.toolResults[0].result.reason).toBe('read_budget_reserved_for_write')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('does not restrict reads after a successful write', async () => {
      context.toolGovernor.taskType = 'large_refactor'
      context.searchToolCount = 8
      context.toolGovernor.metrics.progressEvents.write_applied = 1

      await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/other-service.ts' } }
      ])

      expect(mockExecute).toHaveBeenCalledTimes(1)
    })
  })

  describe('Overlapping readFileLines range checks', () => {
    it('skips readFileLines after the full file was already read', async () => {
      context.fullReadHistory.add('src/main.ts')

      const result = await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 20, endLine: 40 }
        }
      ])

      expect(result.toolResults[0].result).toMatchObject({
        skipped: true,
        cached: true,
        reason: 'full_file_already_read'
      })
      expect(context.toolGovernor.metrics.cacheHits).toBe(1)
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('blocks readFileLines if the requested range is fully contained in a range already read', async () => {
      context.readRangeHistory.push({
        path: 'src/main.ts',
        startLine: 10,
        endLine: 50,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 20, endLine: 40 }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      expect(result.toolResults[0].result.skipped).toBe(true)
      expect(result.toolResults[0].result.message).toContain(
        'is fully contained within a range already read'
      )
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('allows readFileLines if the requested range extends beyond the past range', async () => {
      context.readRangeHistory.push({
        path: 'src/main.ts',
        startLine: 10,
        endLine: 50,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 5, endLine: 30 }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      expect(result.toolResults[0].result.error).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('allows readFileLines if the requested range is on a different file path', async () => {
      context.readRangeHistory.push({
        path: 'src/main.ts',
        startLine: 10,
        endLine: 50,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/utils.ts', startLine: 20, endLine: 40 }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      expect(result.toolResults[0].result.error).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('returns Indonesian error messages for range overlap when useEnglishPrompt is false', async () => {
      context.useEnglishPrompt = false
      context.readRangeHistory.push({
        path: 'src/main.ts',
        startLine: 10,
        endLine: 50,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 20, endLine: 40 }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)
      expect(result.toolResults[0].result.message).toContain('sudah sepenuhnya dibaca')
    })
  })

  describe('Post-patch Verification read blocking', () => {
    it('blocks reading a file immediately after it was successfully written', async () => {
      context.writeHistory.push({
        path: 'src/main.ts',
        toolName: 'patchFile',
        success: true,
        step: 2
      })

      // Try calling readFile
      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFile',
          args: { path: 'src/main.ts' }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      expect(result.toolResults[0].result.skipped).toBe(true)
      expect(result.toolResults[0].result.message).toContain('successfully modified in step')
      expect(mockExecute).not.toHaveBeenCalled()
    })

    it('allows reading a file if previous write failed', async () => {
      context.writeHistory.push({
        path: 'src/main.ts',
        toolName: 'patchFile',
        success: false,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFile',
          args: { path: 'src/main.ts' }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      expect(result.toolResults[0].result.error).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('allows reading a different file after a successful write', async () => {
      context.writeHistory.push({
        path: 'src/main.ts',
        toolName: 'patchFile',
        success: true,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFile',
          args: { path: 'src/utils.ts' }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      expect(result.toolResults[0].result.error).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })

    it('returns Indonesian error messages for verification block when useEnglishPrompt is false', async () => {
      context.useEnglishPrompt = false
      context.writeHistory.push({
        path: 'src/main.ts',
        toolName: 'patchFile',
        success: true,
        step: 2
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFile',
          args: { path: 'src/main.ts' }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)
      expect(result.toolResults[0].result.message).toContain('telah berhasil dimodifikasi')
    })
  })

  describe('Recording tool call successes in history', () => {
    it('records a successful full-file read in read coverage memory', async () => {
      mockExecute.mockResolvedValue({
        content: 'export const value = 1',
        path: '/mock/project/src/main.ts'
      })

      await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/main.ts' } }
      ])

      expect(context.fullReadHistory.has('src/main.ts')).toBe(true)
    })

    it('records successfully located targets in locatedTargets Map for grepFile', async () => {
      mockExecute.mockResolvedValue({
        matches: [{ line: 15, is_match: true }],
        path: 'src/main.ts'
      })

      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'grepFile',
          args: { pattern: 'my-search-key', path: 'src/main.ts' }
        }
      ]

      await dispatchToolCalls(context, toolCalls)

      const targets = context.locatedTargets.get('my-search-key')
      expect(targets).toBeDefined()
      expect(targets?.length).toBe(1)
      expect(targets?.[0]).toEqual({
        path: 'src/main.ts',
        line: 15,
        step: 2 // context.steps was 1, so step is context.steps + 1 = 2
      })
    })

    it('records successfully read line ranges in readRangeHistory', async () => {
      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 10, endLine: 25 }
        }
      ]

      await dispatchToolCalls(context, toolCalls)

      expect(context.readRangeHistory.length).toBe(1)
      expect(context.readRangeHistory[0]).toEqual({
        path: 'src/main.ts',
        startLine: 10,
        endLine: 25,
        step: 2
      })
    })

    it('records successful write operations in writeHistory', async () => {
      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'patchFile',
          args: { path: 'src/main.ts' }
        }
      ]

      await dispatchToolCalls(context, toolCalls)

      expect(context.writeHistory.length).toBe(1)
      expect(context.writeHistory[0]).toEqual({
        path: 'src/main.ts',
        toolName: 'patchFile',
        success: true,
        step: 2
      })
    })

    it('records successful batch createFiles entries in writeHistory', async () => {
      mockExecute.mockResolvedValue({
        success: true,
        operation: 'createFiles',
        files: [
          { success: true, path: '/mock/project/src/main.ts', changed: true },
          { success: true, path: '/mock/project/src/config.ts', changed: true }
        ]
      })

      await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'createFiles',
          args: {
            files: [
              { path: 'src/main.ts', content: 'main' },
              { path: 'src/config.ts', content: 'config' }
            ]
          }
        }
      ])

      expect(context.writeHistory).toEqual([
        { path: '/mock/project/src/main.ts', toolName: 'createFiles', success: true, step: 2 },
        { path: '/mock/project/src/config.ts', toolName: 'createFiles', success: true, step: 2 }
      ])
    })

    it('records governor metrics and progress without changing execution behavior', async () => {
      mockExecute.mockResolvedValue({
        files: ['src/main.ts'],
        pattern: 'API_KEY',
        count: 1
      })

      await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'searchCode',
          args: {
            pattern: 'API_KEY',
            directory: 'src',
            scopeIntent: 'primary',
            resultIntent: 'files_only'
          }
        }
      ])

      expect(context.toolGovernor.metrics).toMatchObject({
        visibleTools: 12,
        requestedCalls: 1,
        executedCalls: 1,
        completedCalls: 1,
        skippedCalls: 0,
        failedCalls: 0,
        consecutiveCallsWithoutProgress: 0
      })
      expect(context.toolGovernor.metrics.progressEvents.target_located).toBe(1)
      expect(context.toolGovernor.metrics.decisionsByReason.policy_allow).toBe(1)
    })

    it('tracks skipped decisions as no-progress without executing the tool', async () => {
      context.searchHistory.push({
        directory: 'src',
        pattern: 'api_key',
        matchedFiles: ['src/main.ts'],
        step: 1,
        scopeIntent: 'primary',
        resultIntent: 'files_only'
      })

      await dispatchToolCalls(context, [
        {
          id: 'call-1',
          name: 'grepFile',
          args: { pattern: 'API_KEY', path: 'src/main.ts' }
        }
      ])

      expect(mockExecute).not.toHaveBeenCalled()
      expect(context.toolGovernor.metrics.skippedCalls).toBe(1)
      expect(context.toolGovernor.metrics.executedCalls).toBe(0)
      expect(context.toolGovernor.metrics.consecutiveCallsWithoutProgress).toBe(1)
      expect(context.toolGovernor.metrics.decisionsByReason.search_result_sufficient).toBe(1)
    })
  })

  describe('Parallel execution hygiene & reservation', () => {
    it('blocks overlapping readFileLines in the same parallel batch and reserves range', async () => {
      const toolCalls: ToolCall[] = [
        {
          id: 'call-1',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 1, endLine: 50 }
        },
        {
          id: 'call-2',
          name: 'readFileLines',
          args: { path: 'src/main.ts', startLine: 10, endLine: 40 }
        }
      ]

      const result = await dispatchToolCalls(context, toolCalls)

      // The first call should not be blocked and should be executed
      expect(result.toolResults[0].result.error).toBeUndefined()
      // The second call should be blocked since it overlaps with the first one in the same batch
      expect(result.toolResults[1].result.skipped).toBe(true)
      expect(result.toolResults[1].result.message).toContain(
        'is fully contained within a range already read'
      )
    })
  })

  describe('Post-patch Verification writeHistory aging', () => {
    it('blocks reading a file immediately (step diff <= 2) but allows it after aging', async () => {
      context.steps = 5 // Current step is step 5 (1-based is step 6)
      context.writeHistory.push({
        path: 'src/main.ts',
        toolName: 'patchFile',
        success: true,
        step: 6 // written at step 6
      })

      // Try reading at step 6 (current step = 6, diff = 0) -> Blocked
      context.steps = 5 // context.steps + 1 = 6
      context.executedToolCalls = []
      const resultBlocked = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'readFile', args: { path: 'src/main.ts' } }
      ])
      expect(resultBlocked.toolResults[0].result.skipped).toBe(true)

      // Try reading at step 8 (current step = 8, diff = 2) -> Blocked
      context.steps = 7 // context.steps + 1 = 8
      context.executedToolCalls = []
      const resultBlocked2 = await dispatchToolCalls(context, [
        { id: 'call-2', name: 'readFile', args: { path: 'src/main.ts' } }
      ])
      expect(resultBlocked2.toolResults[0].result.skipped).toBe(true)

      // Try reading at step 9 (current step = 9, diff = 3) -> Allowed
      context.steps = 8 // context.steps + 1 = 9
      context.executedToolCalls = []
      const resultAllowed = await dispatchToolCalls(context, [
        { id: 'call-3', name: 'readFile', args: { path: 'src/main.ts' } }
      ])
      expect(resultAllowed.toolResults[0].result.error).toBeUndefined()
    })
  })

  describe('searchCode result sufficiency', () => {
    it('skips grepFile after files_only search but allows it after match_context search', async () => {
      context.searchHistory.push({
        directory: 'src',
        pattern: 'my-pattern',
        matchedFiles: ['/mock/project/src/main.ts'],
        step: 1,
        scopeIntent: 'primary',
        resultIntent: 'files_only'
      })

      const skippedResult = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'grepFile', args: { pattern: 'my-pattern', path: 'src/main.ts' } }
      ])

      expect(skippedResult.toolResults[0].result).toMatchObject({
        skipped: true,
        reason: 'search_result_sufficient'
      })
      expect(mockExecute).not.toHaveBeenCalled()

      context.searchHistory[0].resultIntent = 'match_context'
      const allowedResult = await dispatchToolCalls(context, [
        { id: 'call-2', name: 'grepFile', args: { pattern: 'my-pattern', path: 'src/main.ts' } }
      ])

      expect(allowedResult.toolResults[0].result.skipped).toBeUndefined()
      expect(mockExecute).toHaveBeenCalledTimes(1)
    })
  })

  describe('grepFile similar search path check', () => {
    it('blocks grepFile if exact same file path is searched, but allows on different file paths', async () => {
      context.executedToolCalls.push({
        name: 'grepFile',
        args: JSON.stringify({ pattern: 'my-pattern', path: 'src/main.ts' })
      })

      // Try searching same file -> Blocked
      const resultBlocked = await dispatchToolCalls(context, [
        { id: 'call-1', name: 'grepFile', args: { pattern: 'my-pattern', path: 'src/main.ts' } }
      ])
      expect(resultBlocked.toolResults[0].result.skipped).toBe(true)

      // Try searching different file -> Allowed
      const resultAllowed = await dispatchToolCalls(context, [
        { id: 'call-2', name: 'grepFile', args: { pattern: 'my-pattern', path: 'src/utils.ts' } }
      ])
      expect(resultAllowed.toolResults[0].result.error).toBeUndefined()
    })
  })
})
