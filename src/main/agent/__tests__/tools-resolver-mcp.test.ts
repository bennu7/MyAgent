import { describe, it, expect, vi } from 'vitest'

vi.mock('better-sqlite3', () => ({
  default: class {
    prepare() {
      return {
        get: vi.fn(),
        all: vi.fn().mockReturnValue([]),
        run: vi.fn()
      }
    }
    pragma(): void {
      // mock sqlite pragma
    }
  }
}))

import { resolveAgentTools } from '../execution/tools-resolver'

vi.mock('../../tools/tool-registry', () => ({
  toolRegistry: {
    list: () => [
      { name: 'webResearch', description: 'web', parameters: { type: 'object', properties: {} } },
      { name: 'webFetch', description: 'fetch', parameters: { type: 'object', properties: {} } },
      {
        name: 'context7_resolve_library_id',
        description: 'c7',
        parameters: { type: 'object', properties: {} }
      },
      {
        name: 'context7_query_docs',
        description: 'c7',
        parameters: { type: 'object', properties: {} }
      },
      {
        name: 'exa_search',
        description: 'exa',
        parameters: { type: 'object', properties: {} }
      },
      {
        name: 'mcp_exa_search',
        description: 'exa mcp',
        parameters: { type: 'object', properties: {} }
      },
      { name: 'readFile', description: 'read', parameters: { type: 'object', properties: {} } }
    ]
  }
}))

function makeDb({
  context7Enabled = true,
  exaEnabled = true
}: {
  context7Enabled?: boolean
  exaEnabled?: boolean
}) {
  return {
    prepare: vi.fn().mockImplementation((query: string) => ({
      get: vi.fn().mockImplementation((...args: unknown[]) => {
        if (query.includes('FROM mcp_servers') || query.includes('mcp_servers')) {
          if (args[0] === 'context7') return { enabled: context7Enabled ? 1 : 0 }
          if (args[0] === 'exa') return { enabled: exaEnabled ? 1 : 0 }
        }
        if (query.includes('mcp-enabled-exa')) {
          return exaEnabled ? undefined : { value: 'false' }
        }
        return undefined
      }),
      all: vi.fn().mockReturnValue([])
    }))
  }
}

describe('tools-resolver MCP filtering (P0)', () => {
  it('hides context7 tools when mcp_servers.enabled is 0', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify([
        'webResearch',
        'webFetch',
        'context7_resolve_library_id',
        'context7_query_docs',
        'readFile'
      ]),
      dbInstance: makeDb({ context7Enabled: false })
    })
    const names = tools.map((t) => t.name)
    expect(names).not.toContain('context7_resolve_library_id')
    expect(names).not.toContain('context7_query_docs')
    expect(names).toContain('webResearch')
    expect(names).toContain('readFile')
  })

  it('does NOT hide webResearch/webFetch when Exa is disabled', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify([
        'webResearch',
        'webFetch',
        'exa_search',
        'context7_resolve_library_id',
        'readFile'
      ]),
      dbInstance: makeDb({ exaEnabled: false })
    })
    const names = tools.map((t) => t.name)
    expect(names).toContain('webResearch')
    expect(names).toContain('webFetch')
    expect(names).not.toContain('exa_search')
    expect(names).toContain('context7_resolve_library_id')
  })

  it('hides mcp_exa_* tools when Exa mcp_servers.enabled is 0', () => {
    // Inject path only applies for cached tools; this filters legacy/dynamic names
    // already present on the resolved list (e.g. from agent allowlist expansion).
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify(['webResearch', 'mcp_exa_search', 'readFile']),
      dbInstance: makeDb({ exaEnabled: false })
    })
    const names = tools.map((t) => t.name)
    expect(names).toContain('webResearch')
    expect(names).not.toContain('mcp_exa_search')
  })

  it('keeps context7 tools when enabled', () => {
    const tools = resolveAgentTools({
      agentRowTools: JSON.stringify(['context7_resolve_library_id', 'webResearch']),
      dbInstance: makeDb({ context7Enabled: true })
    })
    const names = tools.map((t) => t.name)
    expect(names).toContain('context7_resolve_library_id')
    expect(names).toContain('webResearch')
  })
})
