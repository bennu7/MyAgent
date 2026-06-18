import { vi } from 'vitest'

// Mock database to avoid loading Electron-compiled better-sqlite3 native binary
vi.mock('../../db', () => ({
  default: {
    prepare: vi.fn()
  }
}))

import { describe, expect, it } from 'vitest'
import { resolveExecutionModel } from '../agent-runtime-helpers'

describe('resolveExecutionModel', () => {
  it('keeps the user selected model if auto-routing is disabled', () => {
    const mockDb = {
      prepare: vi.fn().mockReturnValue({
        get: vi.fn().mockReturnValue({ value: 'false' }) // auto-route-enabled = false
      })
    }
    const result = resolveExecutionModel({
      model: 'user-model',
      prompt: 'hello',
      dbInstance: mockDb
    })
    expect(result).toBe('user-model')
  })

  it('overrides the model if auto-routing is enabled and a mapped model is configured', () => {
    const mockGet = vi
      .fn()
      .mockReturnValueOnce({ value: 'true' }) // auto-route-enabled
      .mockReturnValueOnce({ value: 'fast-model-id' }) // auto-route-fast-model

    const mockDb = {
      prepare: vi.fn().mockReturnValue({
        get: mockGet
      })
    }

    const result = resolveExecutionModel({
      model: 'user-model',
      prompt: 'hello', // simple_question -> fast tier
      dbInstance: mockDb
    })
    expect(result).toBe('fast-model-id')
    expect(mockDb.prepare).toHaveBeenNthCalledWith(
      1,
      "SELECT value FROM app_settings WHERE key = 'auto-route-enabled'"
    )
    expect(mockDb.prepare).toHaveBeenNthCalledWith(
      2,
      'SELECT value FROM app_settings WHERE key = ?'
    )
  })

  it('falls back to the user selected model if no mapped model is configured for the resolved tier', () => {
    const mockGet = vi
      .fn()
      .mockReturnValueOnce({ value: 'true' }) // auto-route-enabled
      .mockReturnValueOnce(undefined) // auto-route-fast-model not configured

    const mockDb = {
      prepare: vi.fn().mockReturnValue({
        get: mockGet
      })
    }

    const result = resolveExecutionModel({
      model: 'user-model',
      prompt: 'hello',
      dbInstance: mockDb
    })
    expect(result).toBe('user-model')
  })
})
