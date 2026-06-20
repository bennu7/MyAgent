import { describe, expect, it } from 'vitest'
import { evaluateCapabilityPreflight } from '../governor/tool-capability'
import type { ToolDefinition } from '../../providers/types'

const tools = (names: string[]): ToolDefinition[] =>
  names.map((name) => ({ name, description: name, parameters: {} }))

describe('evaluateCapabilityPreflight', () => {
  it('blocks action tasks without a write capability', () => {
    const result = evaluateCapabilityPreflight({
      taskType: 'large_refactor',
      tools: tools(['readFile', 'searchCode'])
    })

    expect(result.allowed).toBe(false)
    expect(result.reason).toContain('requires source changes')
  })

  it('allows action tasks with patchFile', () => {
    const result = evaluateCapabilityPreflight({
      taskType: 'targeted_edit',
      tools: tools(['readFile', 'patchFile'])
    })

    expect(result.allowed).toBe(true)
    expect(result.availableWriteTools).toEqual(['patchFile'])
  })

  it('allows read-only analysis without write tools', () => {
    expect(
      evaluateCapabilityPreflight({
        taskType: 'codebase_analysis',
        tools: tools(['readFile'])
      }).allowed
    ).toBe(true)
  })
})
