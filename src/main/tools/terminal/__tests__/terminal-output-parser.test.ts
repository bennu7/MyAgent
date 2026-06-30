import { describe, expect, it } from 'vitest'

import { vi } from 'vitest'

vi.mock('../../../terminal/terminal-manager', () => ({
  maskSecrets: (value: string) => value
}))

import {
  MANUAL_INPUT_PROMPT_REGEX,
  SYSTEM_SHELL_PROMPT_REGEX,
  INTERACTIVE_PROMPT_REGEX,
  ANSI_ESCAPE_PATTERN,
  cleanTerminalOutputText,
  getPromptInfo,
  inferTerminalFailureFromOutput,
  classifyCommand,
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

    // Medium / default commands (idle raised from 30s to 45s to tolerate cold builds)
    expect(getCommandLimits('python3 test_fix.py')).toEqual({
      timeoutMs: 60000,
      idleTimeoutMs: 45000
    })
    expect(getCommandLimits('npm run build')).toEqual({ timeoutMs: 60000, idleTimeoutMs: 45000 })

    // User-specified timeouts should override the hard cap but preserve the category idle timeout
    expect(getCommandLimits('git status', 15000)).toEqual({ timeoutMs: 15000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('python3 test_fix.py', 120000)).toEqual({
      timeoutMs: 120000,
      idleTimeoutMs: 45000
    })
  })

  it('classifyCommand returns the resolved category label', () => {
    expect(classifyCommand('git log')).toBe('fast')
    expect(classifyCommand('npm install')).toBe('slow')
    expect(classifyCommand('npm run build')).toBe('medium')
    expect(classifyCommand('echo "install"')).toBe('fast')
    expect(classifyCommand('ls && npm install')).toBe('slow')
    expect(classifyCommand('cd a && cd b && ls')).toBe('fast')
  })

  it('classifies command chains by their effective (non-cd) segment', () => {
    // Multi-level cd chains collapse to the effective command
    expect(getCommandLimits('cd a && cd b && ls')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
    expect(getCommandLimits('cd "my dir" && pwd')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
    // Subshell wrappers are stripped
    expect(getCommandLimits('(git status)')).toEqual({ timeoutMs: 10000, idleTimeoutMs: 5000 })
    // A fast prefix must not mask a slow tail
    expect(getCommandLimits('ls && npm install')).toEqual({
      timeoutMs: 300000,
      idleTimeoutMs: 45000
    })
  })

  it('does not classify substring matches as slow (regression for false positives)', () => {
    // The old \b(install|update|download)\b regex misclassified these as SLOW
    expect(getCommandLimits('echo "install this"')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
    expect(getCommandLimits('echo "download the file"')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
    expect(getCommandLimits('npm run update:db')).toEqual({
      timeoutMs: 60000,
      idleTimeoutMs: 45000
    })
    expect(getCommandLimits('git status --porcelain')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
  })

  it('expands the fast whitelist to cover common read-only git and search commands', () => {
    expect(getCommandLimits('git log --oneline -5')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
    expect(getCommandLimits('git show HEAD')).toEqual({ timeoutMs: 10000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('git stash list')).toEqual({ timeoutMs: 10000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('grep -r "foo" src')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
    expect(getCommandLimits('rg "pattern" .')).toEqual({ timeoutMs: 10000, idleTimeoutMs: 5000 })
    expect(getCommandLimits('find . -name "*.ts"')).toEqual({
      timeoutMs: 10000,
      idleTimeoutMs: 5000
    })
  })

  it('classifies common package managers and network ops as slow', () => {
    expect(getCommandLimits('bun install')).toEqual({ timeoutMs: 300000, idleTimeoutMs: 45000 })
    expect(getCommandLimits('pnpm add react')).toEqual({ timeoutMs: 300000, idleTimeoutMs: 45000 })
    expect(getCommandLimits('yarn install')).toEqual({ timeoutMs: 300000, idleTimeoutMs: 45000 })
    expect(getCommandLimits('docker build -t app .')).toEqual({
      timeoutMs: 300000,
      idleTimeoutMs: 45000
    })
    expect(getCommandLimits('git pull')).toEqual({ timeoutMs: 300000, idleTimeoutMs: 45000 })
    expect(getCommandLimits('brew install node')).toEqual({
      timeoutMs: 300000,
      idleTimeoutMs: 45000
    })
  })

  it('detects Python primary and continuation prompts as interactive', () => {
    expect(INTERACTIVE_PROMPT_REGEX.test('>>>')).toBe(true)
    expect(INTERACTIVE_PROMPT_REGEX.test('>>> ')).toBe(true)
    // Python continuation prompt — previously NOT detected, causing timeouts
    expect(INTERACTIVE_PROMPT_REGEX.test('...')).toBe(true)
    expect(INTERACTIVE_PROMPT_REGEX.test('... ')).toBe(true)
  })

  it('reports isInteractivePrompt true for Python multi-line continuation', () => {
    // PTY emits chunks with newlines; join() has no separator so the newline
    // must live inside the chunk to produce a separate last line.
    const info = getPromptInfo(['for i in range(3):\n', '... '])
    expect(info.isInteractivePrompt).toBe(true)
    expect(info.currentPrompt).toBe('...')
  })
})
