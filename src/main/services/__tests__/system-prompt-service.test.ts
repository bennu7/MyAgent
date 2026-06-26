import { describe, expect, it, vi } from 'vitest'

vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn().mockReturnValue({
      get: vi.fn().mockReturnValue(undefined)
    })
  }
}))

vi.mock('../../terminal/terminal-manager', () => ({
  terminalManager: {
    list: vi.fn().mockReturnValue([])
  }
}))

import { buildSystemPrompt } from '../system-prompt-service'

describe('buildSystemPrompt', () => {
  it('does not expose the internal chat session id to the model prompt', () => {
    const { systemPrompt } = buildSystemPrompt(
      undefined,
      'agentrouter',
      '437fbf12-79f0-4c2e-81b5-dc0eac9659c9'
    )

    expect(systemPrompt).not.toContain('437fbf12-79f0-4c2e-81b5-dc0eac9659c9')
    expect(systemPrompt).not.toContain('Current Chat Session ID')
    expect(systemPrompt).not.toContain('ID Sesi Chat Saat Ini')
  })
})
