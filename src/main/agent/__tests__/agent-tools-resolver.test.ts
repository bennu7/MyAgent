import { describe, expect, it } from 'vitest'
import { expandConfiguredToolNames } from '../execution/tools-resolver'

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
