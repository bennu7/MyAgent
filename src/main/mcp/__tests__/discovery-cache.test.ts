import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGet = vi.fn()

vi.mock('../../db', () => ({
  default: {
    prepare: () => ({
      get: mockGet
    })
  }
}))

import {
  MCP_DISCOVERY_TTL_MS,
  isServerDiscoveryCacheFresh,
  parseDiscoveryTimestamp,
  shouldRediscoverMcpServer
} from '../discovery-cache'

beforeEach(() => {
  mockGet.mockReset()
})

describe('parseDiscoveryTimestamp', () => {
  it('parses SQLite UTC datetime strings', () => {
    expect(parseDiscoveryTimestamp('2026-07-13 10:51:39')).toBe(
      Date.parse('2026-07-13T10:51:39.000Z')
    )
  })

  it('parses ISO timestamps with Z suffix', () => {
    expect(parseDiscoveryTimestamp('2026-07-13T10:51:39.123Z')).toBe(
      Date.parse('2026-07-13T10:51:39.123Z')
    )
  })
})

describe('isServerDiscoveryCacheFresh', () => {
  it('returns false when cache is empty', () => {
    mockGet.mockReturnValue({ cached_at: null })
    expect(isServerDiscoveryCacheFresh({ serverId: 'exa' })).toBe(false)
  })

  it('returns true when cache is within TTL', () => {
    const recent = new Date(Date.now() - 60_000).toISOString()
    mockGet.mockReturnValue({ cached_at: recent })
    expect(isServerDiscoveryCacheFresh({ serverId: 'exa' })).toBe(true)
  })

  it('returns false when cache is older than TTL', () => {
    const stale = new Date(Date.now() - MCP_DISCOVERY_TTL_MS - 1_000).toISOString()
    mockGet.mockReturnValue({ cached_at: stale })
    expect(isServerDiscoveryCacheFresh({ serverId: 'exa' })).toBe(false)
  })
})

describe('shouldRediscoverMcpServer', () => {
  it('forces rediscovery when force is true', () => {
    expect(
      shouldRediscoverMcpServer({
        serverId: 'exa',
        prompt: 'read this file',
        force: true
      })
    ).toBe(true)
  })

  it('rediscovers when prompt has MCP intent', () => {
    expect(
      shouldRediscoverMcpServer({
        serverId: 'exa',
        prompt: 'list MCP servers in the hub'
      })
    ).toBe(true)
  })

  it('rediscovers when cache is empty', () => {
    mockGet.mockReturnValue({ cached_at: null })
    expect(
      shouldRediscoverMcpServer({
        serverId: 'exa',
        prompt: 'explain this code'
      })
    ).toBe(true)
  })

  it('skips rediscovery for routine prompts when cache is fresh', () => {
    const recent = new Date(Date.now() - 60_000).toISOString()
    mockGet.mockReturnValue({ cached_at: recent })
    expect(
      shouldRediscoverMcpServer({
        serverId: 'exa',
        prompt: 'jelaskan fungsi ini'
      })
    ).toBe(false)
  })

  it('uses a five minute default TTL constant', () => {
    expect(MCP_DISCOVERY_TTL_MS).toBe(300_000)
  })
})
