import { describe, expect, it } from 'vitest'

import { vi } from 'vitest'

vi.mock('../../../terminal/terminal-manager', () => ({
  maskSecrets: (value: string) => value
}))

import {
  MANUAL_INPUT_PROMPT_REGEX,
  inferTerminalFailureFromOutput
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
})
