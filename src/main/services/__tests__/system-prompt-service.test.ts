import { describe, expect, it, vi, beforeEach } from 'vitest'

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

const { mockListServers, mockGetStatus } = vi.hoisted(() => ({
  mockListServers: vi.fn().mockReturnValue([]),
  mockGetStatus: vi.fn()
}))

vi.mock('../mcp-server-service', () => ({
  mcpServerService: {
    listServers: mockListServers
  }
}))

vi.mock('../../mcp/mcp-client-manager', () => ({
  mcpClientManager: {
    getStatus: mockGetStatus
  }
}))

import {
  buildSystemPrompt,
  buildMcpHubSummary,
  buildResolvedToolGuidance
} from '../system-prompt-service'

describe('buildSystemPrompt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockListServers.mockReturnValue([])
  })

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

  it('buildMcpHubSummary returns empty string when no servers are registered', () => {
    mockListServers.mockReturnValue([])
    expect(buildMcpHubSummary()).toBe('')
  })

  it('buildMcpHubSummary formats active and failed servers correctly', () => {
    mockListServers.mockReturnValue([
      { id: 'c7', name: 'Context7', enabled: true, transport: 'http' },
      { id: 'custom', name: 'Custom API', enabled: true, transport: 'stdio' }
    ])

    mockGetStatus.mockImplementation((id: string) => {
      if (id === 'c7') {
        return { state: 'connected', toolCount: 2, lastError: null }
      }
      return { state: 'error', toolCount: null, lastError: 'ENOENT' }
    })

    const summary = buildMcpHubSummary()
    expect(summary).toContain('[MCP Hub] 2 servers')
    expect(summary).toContain('Context7 (enabled, http, 2 tools)')
    expect(summary).toContain('Custom API (enabled, stdio, error: ENOENT)')
  })

  it('injects MCP Hub live summary into system prompt if servers exist', () => {
    mockListServers.mockReturnValue([
      { id: 'c7', name: 'Context7', enabled: true, transport: 'http' }
    ])
    mockGetStatus.mockReturnValue({ state: 'connected', toolCount: 5, lastError: null })

    const { systemPrompt } = buildSystemPrompt(undefined, 'agentrouter')
    expect(systemPrompt).toContain(
      '[MCP Hub] 1 server: Context7 (enabled, http, 5 tools). Registry is app-wide (not in project files).'
    )
    expect(systemPrompt).toContain('## MCP Hub Architecture')
    expect(systemPrompt).toContain('Do NOT use listFiles')
  })

  it('buildResolvedToolGuidance prioritizes firecrawl_search over firecrawl_agent', () => {
    const guidance = buildResolvedToolGuidance({
      toolNames: ['mcp_firecrawl_firecrawl_search', 'mcp_firecrawl_firecrawl_agent'],
      useEnglish: true,
      taskType: 'simple_question'
    })

    expect(guidance).toContain('mcp_firecrawl_firecrawl_search')
    expect(guidance).toContain('Do NOT use mcp_firecrawl_firecrawl_agent')
  })
})
