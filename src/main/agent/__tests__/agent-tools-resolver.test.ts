import { describe, expect, it, vi } from 'vitest'

vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: vi.fn().mockReturnValue([
      { name: 'readFile', description: 'Read', parameters: {} },
      { name: 'readFileLines', description: 'Read lines', parameters: {} },
      { name: 'grepFile', description: 'Grep', parameters: {} },
      { name: 'searchCode', description: 'Search', parameters: {} },
      { name: 'terminal_exec', description: 'Terminal', parameters: {} },
      { name: 'gitStatus', description: 'Git status', parameters: {} },
      { name: 'gitLog', description: 'Git log', parameters: {} },
      { name: 'gitDiff', description: 'Git diff', parameters: {} },
      { name: 'gitBranch', description: 'Git branch', parameters: {} },
      { name: 'gitRemote', description: 'Git remote', parameters: {} },
      { name: 'gitShow', description: 'Git show', parameters: {} },
      { name: 'gitCompare', description: 'Git compare', parameters: {} },
      { name: 'gitAdd', description: 'Git add', parameters: {} },
      { name: 'gitCommit', description: 'Git commit', parameters: {} }
    ])
  }
}))

import {
  expandConfiguredToolNames,
  hasReadOnlyGitIntent,
  resolveAgentTools
} from '../execution/tools-resolver'

const dbStub = {
  prepare: vi.fn().mockReturnValue({
    get: vi.fn().mockReturnValue(undefined)
  })
}

describe('expandConfiguredToolNames', () => {
  it('maps legacy executor capabilities to current tools', () => {
    expect(expandConfiguredToolNames(['readFile', 'writeFile', 'executeCommand'])).toEqual([
      'readFile',
      'createFile',
      'editFile',
      'patchFile',
      'terminal_exec'
    ])
  })

  it('deduplicates expanded and explicit tool names', () => {
    expect(expandConfiguredToolNames(['writeFile', 'patchFile'])).toEqual([
      'createFile',
      'editFile',
      'patchFile'
    ])
  })
})

describe('hasReadOnlyGitIntent', () => {
  it('detects repository-inspection prompts', () => {
    expect(
      hasReadOnlyGitIntent(
        'analisa keseluruhan perubahan source code ini lalu buatkan visualisasi flow dengan perbandingan git diff atau git status'
      )
    ).toBe(true)
  })

  it('ignores unrelated prompts', () => {
    expect(hasReadOnlyGitIntent('jelaskan arsitektur renderer')).toBe(false)
  })
})

describe('resolveAgentTools', () => {
  it('keeps configured tools for normal non-git prompts', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify(['readFile', 'searchCode', 'terminal_exec']),
      dbInstance: dbStub,
      prompt: 'jelaskan arsitektur project'
    })

    expect(tools.map((tool) => tool.name)).toEqual(['readFile', 'searchCode', 'terminal_exec'])
  })

  it('narrows visible tools for bounded file analysis', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify([
        'readFile',
        'readFileLines',
        'grepFile',
        'searchCode',
        'terminal_exec'
      ]),
      dbInstance: dbStub,
      prompt:
        'analisa apakah login page angular ini @[src/app/components/login/login.component.html] dan @[src/app/components/login/login.component.ts] ini role nya static adalah dpp?',
      taskType: 'bounded_file_analysis'
    })

    expect(tools.map((tool) => tool.name)).toEqual(['readFile', 'readFileLines', 'grepFile'])
  })

  it('dynamically exposes read-only git tools for git-analysis prompts', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify(['readFile', 'searchCode', 'terminal_exec']),
      dbInstance: dbStub,
      prompt: 'cek git diff dan git status untuk perubahan source code ini',
      taskType: 'codebase_analysis'
    })

    expect(tools.map((tool) => tool.name)).toEqual([
      'readFile',
      'searchCode',
      'terminal_exec',
      'gitStatus',
      'gitLog',
      'gitDiff',
      'gitBranch',
      'gitRemote',
      'gitShow',
      'gitCompare'
    ])
    expect(tools.map((tool) => tool.name)).not.toContain('gitAdd')
    expect(tools.map((tool) => tool.name)).not.toContain('gitCommit')
  })

  it('exposes only verification git tools for mutation tasks without explicit git prompts', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify(['readFile', 'patchFile', 'terminal_exec']),
      dbInstance: dbStub,
      prompt: 'refactor service auth supaya pakai dependency injection',
      taskType: 'large_refactor'
    })

    expect(tools.map((tool) => tool.name)).toEqual([
      'readFile',
      'terminal_exec',
      'gitStatus',
      'gitDiff',
      'gitCompare'
    ])
    expect(tools.map((tool) => tool.name)).not.toContain('gitLog')
    expect(tools.map((tool) => tool.name)).not.toContain('gitShow')
  })
})
