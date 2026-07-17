import { describe, it, expect } from 'vitest'
import { pickTerminalSessionId } from '../terminal/terminal-session-policy'

describe('pickTerminalSessionId', () => {
  const active = ['t1', 't2', 't3']

  it('prefers explicit requested id when active', () => {
    expect(
      pickTerminalSessionId({
        requestedId: 't2',
        boundId: 't1',
        activeIds: active
      })
    ).toEqual({ sessionId: 't2', reason: 'requested' })
  })

  it('falls back to bound id when request is missing', () => {
    expect(
      pickTerminalSessionId({
        boundId: 't2',
        activeIds: active
      })
    ).toEqual({ sessionId: 't2', reason: 'bound' })
  })

  it('falls back to bound when requested id is inactive', () => {
    expect(
      pickTerminalSessionId({
        requestedId: 'gone',
        boundId: 't3',
        activeIds: active
      })
    ).toEqual({ sessionId: 't3', reason: 'bound' })
  })

  it('uses the only active session when no bind or request', () => {
    expect(
      pickTerminalSessionId({
        activeIds: ['only']
      })
    ).toEqual({ sessionId: 'only', reason: 'single_active' })
  })

  it('uses first active when multiple sessions and no bind', () => {
    expect(
      pickTerminalSessionId({
        activeIds: active
      })
    ).toEqual({ sessionId: 't1', reason: 'first_active' })
  })

  it('returns none when no active sessions', () => {
    expect(
      pickTerminalSessionId({
        boundId: 'stale',
        activeIds: []
      })
    ).toEqual({ sessionId: null, reason: 'bound_invalid' })
  })

  it('returns requested_invalid when request is stale and no other candidates', () => {
    expect(
      pickTerminalSessionId({
        requestedId: 'gone',
        activeIds: []
      })
    ).toEqual({ sessionId: null, reason: 'requested_invalid' })
  })
})
