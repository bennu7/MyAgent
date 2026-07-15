import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGet = vi.fn()
const mockAll = vi.fn()
const mockRun = vi.fn()

vi.mock('better-sqlite3', () => ({
  default: class {
    prepare() {
      return { get: mockGet, all: mockAll, run: mockRun }
    }
    pragma(): void {
      // mock sqlite pragma
    }
    transaction(fn: (...args: unknown[]) => unknown) {
      return fn
    }
  }
}))

vi.mock('../../mcp/mcp-client-manager', () => ({
  mcpClientManager: {
    getStatus: vi.fn(),
    disconnect: vi.fn(),
    discoverTools: vi.fn(),
    testConnection: vi.fn()
  }
}))

vi.mock('../../mcp/setup-from-recipe', () => ({
  setupMcpFromRecipe: vi.fn()
}))

import { registerMcpAgentTools } from '../mcp-agent-tools'
import { toolRegistry } from '../tool-registry'
import { mcpClientManager } from '../../mcp/mcp-client-manager'
import { setupMcpFromRecipe } from '../../mcp/setup-from-recipe'
import * as fs from 'fs'
import * as path from 'path'

describe('MCP Agent Tools', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    registerMcpAgentTools()
  })

  it('mcp_list_servers returns servers on success', async () => {
    mockAll.mockReturnValue([
      {
        id: 'c7',
        name: 'Context7',
        description: 'docs',
        enabled: 1,
        transport: 'http',
        url: 'https://mcp.context7.com/mcp',
        command: null,
        args: null,
        cwd: null,
        headers: null,
        env: null,
        allowed_tools: null,
        disabled_tools: null,
        timeout_ms: 30000,
        sort_order: 0,
        is_builtin: 1,
        created_at: 'now',
        updated_at: 'now'
      }
    ])

    vi.mocked(mcpClientManager.getStatus).mockReturnValue({
      serverId: 'c7',
      state: 'connected',
      connected: true,
      lastError: null,
      toolCount: 2,
      lastCheckedAt: 'now'
    })

    const result = (await toolRegistry.execute('mcp_list_servers', {}, {})) as any
    expect(result.success).toBe(true)
    expect(result.servers).toHaveLength(1)
    expect(result.servers[0].id).toBe('c7')
    expect(result.servers[0].state).toBe('connected')
  })

  it('mcp_list_tools returns tools from cache', async () => {
    mockGet.mockReturnValue({
      id: 'c7',
      name: 'Context7',
      enabled: 1,
      transport: 'http',
      disabled_tools: JSON.stringify(['context7_query_docs'])
    })

    mockAll.mockReturnValue([
      { tool_name: 'context7_resolve_library_id', description: 'resolve' },
      { tool_name: 'context7_query_docs', description: 'query' }
    ])

    const result = (await toolRegistry.execute('mcp_list_tools', { serverId: 'c7' }, {})) as any
    expect(result.success).toBe(true)
    expect(result.tools).toHaveLength(2)
    expect(result.tools[0].name).toBe('context7_resolve_library_id')
    expect(result.tools[0].enabled).toBe(true)
    expect(result.tools[1].name).toBe('context7_query_docs')
    expect(result.tools[1].enabled).toBe(false)
  })

  it('mcp_list_tools triggers self-healing discovery when cache is empty', async () => {
    mockGet.mockReturnValue({
      id: 'c7',
      name: 'Context7',
      enabled: 1,
      transport: 'http',
      disabled_tools: JSON.stringify([])
    })

    // Cache is empty
    mockAll.mockReturnValue([])

    vi.mocked(mcpClientManager.discoverTools).mockResolvedValue([
      { name: 'context7_resolve_library_id', description: 'resolve' }
    ])

    const result = (await toolRegistry.execute('mcp_list_tools', { serverId: 'c7' }, {})) as any
    expect(result.success).toBe(true)
    expect(mcpClientManager.discoverTools).toHaveBeenCalledWith('c7')
    expect(result.tools).toHaveLength(1)
    expect(result.tools[0].name).toBe('context7_resolve_library_id')
  })

  it('mcp_setup_from_recipe delegates to setupMcpFromRecipe', async () => {
    vi.mocked(setupMcpFromRecipe).mockResolvedValue({
      success: true,
      recipe: 'firecrawl',
      serverId: 'firecrawl',
      created: true,
      updated: false,
      corrections: ['Registered MCP server from recipe.'],
      toolsDiscovered: 26,
      disabledTools: ['firecrawl_agent'],
      preferredTools: ['firecrawl_search']
    })

    const result = (await toolRegistry.execute(
      'mcp_setup_from_recipe',
      { recipe: 'firecrawl', apiKey: 'fc-test-key-123' },
      {}
    )) as any

    expect(setupMcpFromRecipe).toHaveBeenCalledWith({
      recipeId: 'firecrawl',
      apiKey: 'fc-test-key-123',
      force: false
    })
    expect(result.success).toBe(true)
    expect(result.toolsDiscovered).toBe(26)
  })

  it('mcp_enable_server sets enabled flag', async () => {
    mockRun.mockReturnValue({ changes: 1 })
    const result = await toolRegistry.execute('mcp_enable_server', { id: 'c7' }, {})
    expect(result.success).toBe(true)
  })

  it('mcp_disable_server sets disabled flag and disconnects', async () => {
    mockRun.mockReturnValue({ changes: 1 })
    const result = await toolRegistry.execute('mcp_disable_server', { id: 'c7' }, {})
    expect(result.success).toBe(true)
    expect(mcpClientManager.disconnect).toHaveBeenCalledWith('c7')
  })

  it('mcp_remove_server rejects builtin and removes custom server', async () => {
    // Return builtin config
    mockGet.mockReturnValueOnce({
      id: 'context7',
      name: 'Context7',
      is_builtin: 1
    })

    const failResult = await toolRegistry.execute('mcp_remove_server', { id: 'context7' }, {})
    expect(failResult.success).toBe(false)
    expect(failResult.error).toContain('Cannot remove built-in')

    // Return custom config
    mockGet.mockReturnValueOnce({
      id: 'custom',
      name: 'Custom',
      is_builtin: 0
    })
    mockRun.mockReturnValue({ changes: 1 })

    const successResult = await toolRegistry.execute('mcp_remove_server', { id: 'custom' }, {})
    expect(successResult.success).toBe(true)
    expect(mcpClientManager.disconnect).toHaveBeenCalledWith('custom')
  })

  it('mcp_create_python_server scaffolds server files', async () => {
    const tmpDir = path.join(__dirname, 'tmp-mcp-scaffold')
    fs.mkdirSync(tmpDir, { recursive: true })

    try {
      const result = await toolRegistry.execute(
        'mcp_create_python_server',
        { serverId: 'test-py-mcp' },
        { projectRoot: tmpDir }
      )

      expect(result.success).toBe(true)
      expect(fs.existsSync(path.join(tmpDir, '.myagent', 'mcp', 'test-py-mcp', 'server.py'))).toBe(
        true
      )
      expect(
        fs.existsSync(path.join(tmpDir, '.myagent', 'mcp', 'test-py-mcp', 'requirements.txt'))
      ).toBe(true)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
