import { describe, expect, it } from 'vitest'

import { vi } from 'vitest'

vi.mock('../../../terminal/terminal-manager', () => ({
  maskSecrets: (value: string) => value
}))

import {
  MANUAL_INPUT_PROMPT_REGEX,
  SYSTEM_SHELL_PROMPT_REGEX,
  ANSI_ESCAPE_PATTERN,
  cleanTerminalOutputText,
  inferTerminalFailureFromOutput,
  getCommandLimits
} from '../terminal-output-parser'

describe('terminal output parser', () => {
  it('detects common package manager confirmation prompts', () => {
    expect(MANUAL_INPUT_PROMPT_REGEX.test('Ok to proceed? (y)')).toBe(true)
    expect(MANUAL_INPUT_PROMPT_REGEX.test('Proceed? (yes)')).toBe(true)
    expect(MANUAL_INPUT_PROMPT_REGEX.test('Are you sure? (y/n)')).toBe(true)
  })

  it('infers scaffold directory conflicts from CLI output', () => {
    expect(
      inferTerminalFailureFromOutput(
        'The directory test-tool-calls-myagent contains files that could conflict: .workspace/'
      )
    ).toMatchObject({
      failureKind: 'scaffold_directory_conflict'
    })
  })

  it('matches system shell prompts with custom icons and trailing styling', () => {
    expect(SYSTEM_SHELL_PROMPT_REGEX.test('╰─❯')).toBe(true)
    expect(SYSTEM_SHELL_PROMPT_REGEX.test('╰─❯ ')).toBe(true)
    // Custom prompts ending with ANSI styles and spaces
    expect(SYSTEM_SHELL_PROMPT_REGEX.test('╰─❯ \u001b[0m')).toBe(true)
    expect(SYSTEM_SHELL_PROMPT_REGEX.test('╰─❯\u001b[m ')).toBe(true)
    expect(SYSTEM_SHELL_PROMPT_REGEX.test('user@host:~$ ')).toBe(true)
  })

  it('strips bracketed and non-bracketed ANSI escape codes', () => {
    // Normal bracket ANSI color code
    const rawBracket = '\u001b[1;32mHello\u001b[0m'
    expect(rawBracket.replace(ANSI_ESCAPE_PATTERN, '')).toBe('Hello')

    // Font selection escape code (non-bracket)
    const rawFont = '\u001b(BHello'
    expect(rawFont.replace(ANSI_ESCAPE_PATTERN, '')).toBe('Hello')
  })

  it('globally cleans carriage return characters from terminal output', () => {
    const rawOutput = 'Line 1\r\nLine 2\r\nLine 3\r'
    expect(cleanTerminalOutputText(rawOutput)).toBe('Line 1\nLine 2\nLine 3')
  })

  it('classifies command limits correctly by category', () => {
    // Fast commands
    expect(getCommandLimits('git status')).toEqual({ timeoutMs: 10000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('ls -la')).toEqual({ timeoutMs: 10000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('cd convert-csv-excel && pwd')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })

    // Slow commands
    expect(getCommandLimits('npm install -g yarn')).toEqual({
      timeoutMs: 300000,
      idleTimeoutMs: 45000
    })
    expect(getCommandLimits('pip install pandas')).toEqual({
      timeoutMs: 300000,
      idleTimeoutMs: 45000
    })
    expect(getCommandLimits('git clone https://github.com/foo/bar.git')).toEqual({
      timeoutMs: 300000,
      idleTimeoutMs: 45000
    })

    // Medium / default commands
    expect(getCommandLimits('python3 test_fix.py')).toEqual({
      timeoutMs: 60000,
      idleTimeoutMs: 30000
    })
    expect(getCommandLimits('npm run build')).toEqual({ timeoutMs: 60000, idleTimeoutMs: 30000 })

    // User-specified timeouts should override the hard cap but preserve the category idle timeout
    expect(getCommandLimits('git status', 15000)).toEqual({ timeoutMs: 15000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('python3 test_fix.py', 120000)).toEqual({
      timeoutMs: 120000,
      idleTimeoutMs: 30000
    })
  })
})
