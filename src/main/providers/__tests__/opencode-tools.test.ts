import { vi, describe, expect, it } from 'vitest'

vi.mock('../../db', () => ({
  default: {}
}))

import { formatOpenCodeTools } from '../opencode-provider'

describe('formatOpenCodeTools', () => {
  it('formats only the resolved tools supplied to the provider', () => {
    const result = formatOpenCodeTools([
      { name: 'readFile', description: 'Read', parameters: { type: 'object' } },
      { name: 'patchFile', description: 'Patch', parameters: { type: 'object' } }
    ])

    expect(result?.map((tool) => tool.function.name)).toEqual(['readFile', 'patchFile'])
  })

  it('omits tools when synthesis disables them', () => {
    expect(formatOpenCodeTools(undefined)).toBeUndefined()
    expect(formatOpenCodeTools([])).toBeUndefined()
  })
})
