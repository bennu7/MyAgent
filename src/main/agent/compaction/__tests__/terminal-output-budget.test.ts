import { describe, it, expect } from 'vitest'
import { resolveTerminalOutputBudget, truncateHeadTail } from '../terminal-output-budget'
import {
  TERMINAL_OUTPUT_BUDGET_DEFAULT,
  TERMINAL_OUTPUT_BUDGET_INTERACTIVE,
  TERMINAL_OUTPUT_BUDGET_NOISY
} from '../compact-types'

describe('resolveTerminalOutputBudget', () => {
  it('classifies SQL / SHOW as interactive with large budget', () => {
    const r = resolveTerminalOutputBudget({ command: 'SHOW TABLES;' })
    expect(r.family).toBe('interactive')
    expect(r.maxChars).toBe(TERMINAL_OUTPUT_BUDGET_INTERACTIVE)
  })

  it('classifies DESCRIBE as interactive', () => {
    expect(resolveTerminalOutputBudget({ command: 'DESCRIBE users' }).family).toBe('interactive')
  })

  it('classifies mysql> prompt as interactive even for short command', () => {
    const r = resolveTerminalOutputBudget({
      command: 'SELECT 1',
      currentPrompt: 'mysql>',
      isInteractivePrompt: true
    })
    expect(r.family).toBe('interactive')
    expect(r.maxChars).toBe(TERMINAL_OUTPUT_BUDGET_INTERACTIVE)
  })

  it('classifies test runners as noisy with small budget', () => {
    const r = resolveTerminalOutputBudget({ command: 'npm test' })
    expect(r.family).toBe('noisy')
    expect(r.maxChars).toBe(TERMINAL_OUTPUT_BUDGET_NOISY)
  })

  it('classifies plain shell as default', () => {
    const r = resolveTerminalOutputBudget({ command: 'ls -la' })
    expect(r.family).toBe('default')
    expect(r.maxChars).toBe(TERMINAL_OUTPUT_BUDGET_DEFAULT)
  })
})

describe('truncateHeadTail', () => {
  it('returns original when under limit', () => {
    expect(truncateHeadTail('hello', 100)).toBe('hello')
  })

  it('keeps both head and tail when truncating', () => {
    const head = 'HEAD_MARKER' + 'a'.repeat(400)
    const mid = 'MID_NOISE' + 'b'.repeat(4000)
    const tail = 'c'.repeat(400) + 'TAIL_MARKER'
    const full = head + mid + tail
    const out = truncateHeadTail(full, 800)

    expect(out.length).toBeLessThanOrEqual(800 + 30)
    expect(out).toContain('HEAD_MARKER')
    expect(out).toContain('TAIL_MARKER')
    expect(out).toContain('truncated middle')
    expect(out.includes('MID_NOISE')).toBe(false)
  })
})
