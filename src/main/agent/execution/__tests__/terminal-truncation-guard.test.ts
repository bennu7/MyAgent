import { describe, it, expect } from 'vitest'
import {
  countTruncatedTerminalExecs,
  evaluateTerminalTruncationLoop,
  isWideTerminalDumpCommand,
  TERMINAL_TRUNCATE_RETRY_LIMIT,
  wasTerminalResultTruncatedForModel
} from '../terminal-truncation-guard'
import type { AgentExecutionContext } from '../../runtime/context'

function makeContext(
  results: Array<{ name: string; result: Record<string, unknown> }>
): AgentExecutionContext {
  return {
    lastToolResultsForFallback: results
  } as AgentExecutionContext
}

describe('isWideTerminalDumpCommand', () => {
  it('flags wide SELECT / information_schema dumps', () => {
    expect(
      isWideTerminalDumpCommand(
        'SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = DATABASE()'
      )
    ).toBe(true)
    expect(isWideTerminalDumpCommand('SELECT * FROM users')).toBe(true)
  })

  it('allows narrow queries', () => {
    expect(isWideTerminalDumpCommand('SELECT * FROM users LIMIT 5')).toBe(false)
    expect(isWideTerminalDumpCommand('DESCRIBE users')).toBe(false)
    expect(isWideTerminalDumpCommand('SHOW TABLES')).toBe(false)
  })
})

describe('wasTerminalResultTruncatedForModel', () => {
  it('detects compacted / outputTruncated flags', () => {
    expect(wasTerminalResultTruncatedForModel({ compacted: true, output: 'x' })).toBe(true)
    expect(wasTerminalResultTruncatedForModel({ outputTruncated: true, output: 'x' })).toBe(true)
  })

  it('detects oversized raw output vs adaptive budget', () => {
    expect(
      wasTerminalResultTruncatedForModel({
        command: 'npm test',
        output: 'x'.repeat(5000)
      })
    ).toBe(true)
  })
})

describe('evaluateTerminalTruncationLoop', () => {
  it('does not block under the retry limit', () => {
    const ctx = makeContext([
      {
        name: 'terminal_exec',
        result: { command: 'SELECT 1', compacted: true, output: 'x' }
      }
    ])
    const decision = evaluateTerminalTruncationLoop({
      context: ctx,
      command: 'SELECT * FROM t'
    })
    expect(decision.shouldBlock).toBe(false)
    expect(countTruncatedTerminalExecs(ctx)).toBe(1)
  })

  it('blocks wide dumps after enough truncations', () => {
    const trunc = { command: 'SELECT * FROM big', compacted: true, output: 'partial' }
    const ctx = makeContext(
      Array.from({ length: TERMINAL_TRUNCATE_RETRY_LIMIT }, () => ({
        name: 'terminal_exec',
        result: trunc
      }))
    )
    const decision = evaluateTerminalTruncationLoop({
      context: ctx,
      command: 'SELECT table_name FROM information_schema.tables',
      useEnglish: true
    })
    expect(decision.shouldBlock).toBe(true)
    expect(decision.reason).toBe('terminal_truncation_loop_blocked')
    expect(decision.message).toMatch(/truncated/i)
  })

  it('still allows DESCRIBE after truncations', () => {
    const trunc = { command: 'SELECT * FROM big', compacted: true, output: 'partial' }
    const ctx = makeContext(
      Array.from({ length: TERMINAL_TRUNCATE_RETRY_LIMIT }, () => ({
        name: 'terminal_exec',
        result: trunc
      }))
    )
    const decision = evaluateTerminalTruncationLoop({
      context: ctx,
      command: 'DESCRIBE users;'
    })
    expect(decision.shouldBlock).toBe(false)
    expect(decision.reason).toBe('narrow_command_allowed')
  })
})
