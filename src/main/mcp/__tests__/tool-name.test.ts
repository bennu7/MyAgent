import { describe, it, expect } from 'vitest'
import {
  buildMcpToolName,
  parseMcpToolName,
  isDynamicMcpTool,
  isValidMcpServerId
} from '../tool-name'

describe('buildMcpToolName', () => {
  it('builds mcp_<serverId>_<toolName>', () => {
    expect(buildMcpToolName('myserver', 'search')).toBe('mcp_myserver_search')
    expect(buildMcpToolName('exa', 'fetch')).toBe('mcp_exa_fetch')
  })

  it('preserves hyphens in tool names', () => {
    expect(buildMcpToolName('c7', 'resolve-library-id')).toBe('mcp_c7_resolve-library-id')
  })
})

describe('parseMcpToolName', () => {
  it('parses serverId and toolName', () => {
    expect(parseMcpToolName('mcp_myserver_search')).toEqual({
      serverId: 'myserver',
      toolName: 'search'
    })
  })

  it('handles tool names with hyphens', () => {
    expect(parseMcpToolName('mcp_exa_web-fetch')).toEqual({
      serverId: 'exa',
      toolName: 'web-fetch'
    })
  })

  it('handles single-char serverId', () => {
    expect(parseMcpToolName('mcp_x_tool')).toEqual({
      serverId: 'x',
      toolName: 'tool'
    })
  })

  it('returns null for context7 tools', () => {
    expect(parseMcpToolName('context7_resolve_library_id')).toBeNull()
  })

  it('returns null for administrative mcp tools', () => {
    expect(parseMcpToolName('mcp_list_servers')).toBeNull()
    expect(parseMcpToolName('mcp_list_tools')).toBeNull()
    expect(parseMcpToolName('mcp_add_server')).toBeNull()
    expect(parseMcpToolName('mcp_setup_from_recipe')).toBeNull()
    expect(parseMcpToolName('mcp_update_server')).toBeNull()
    expect(parseMcpToolName('mcp_call_tool')).toBeNull()
  })

  it('returns null for non-mcp tools', () => {
    expect(parseMcpToolName('readFile')).toBeNull()
    expect(parseMcpToolName('webResearch')).toBeNull()
  })

  it('returns null for bare mcp_ prefix', () => {
    expect(parseMcpToolName('mcp_')).toBeNull()
    expect(parseMcpToolName('mcp_serverid')).toBeNull()
  })
})

describe('isDynamicMcpTool', () => {
  it('returns true for mcp_* tools', () => {
    expect(isDynamicMcpTool('mcp_myserver_search')).toBe(true)
    expect(isDynamicMcpTool('mcp_exa_fetch')).toBe(true)
  })

  it('returns false for context7_* tools', () => {
    expect(isDynamicMcpTool('context7_resolve_library_id')).toBe(false)
    expect(isDynamicMcpTool('context7_query_docs')).toBe(false)
  })

  it('returns false for non-mcp tools', () => {
    expect(isDynamicMcpTool('readFile')).toBe(false)
    expect(isDynamicMcpTool('webResearch')).toBe(false)
    expect(isDynamicMcpTool('terminal_exec')).toBe(false)
  })

  it('returns false for administrative mcp tools', () => {
    expect(isDynamicMcpTool('mcp_list_servers')).toBe(false)
    expect(isDynamicMcpTool('mcp_list_tools')).toBe(false)
    expect(isDynamicMcpTool('mcp_add_server')).toBe(false)
    expect(isDynamicMcpTool('mcp_setup_from_recipe')).toBe(false)
    expect(isDynamicMcpTool('mcp_update_server')).toBe(false)
    expect(isDynamicMcpTool('mcp_call_tool')).toBe(false)
  })
})

describe('isValidMcpServerId', () => {
  it('accepts alphanumeric + hyphens', () => {
    expect(isValidMcpServerId('myserver')).toBe(true)
    expect(isValidMcpServerId('my-server')).toBe(true)
    expect(isValidMcpServerId('exa')).toBe(true)
    expect(isValidMcpServerId('a')).toBe(true)
    expect(isValidMcpServerId('abc123')).toBe(true)
  })

  it('rejects underscores', () => {
    expect(isValidMcpServerId('my_server')).toBe(false)
    expect(isValidMcpServerId('a_b')).toBe(false)
  })

  it('rejects empty or invalid chars', () => {
    expect(isValidMcpServerId('')).toBe(false)
    expect(isValidMcpServerId('MyServer')).toBe(false)
    expect(isValidMcpServerId('my server')).toBe(false)
    expect(isValidMcpServerId('-myserver')).toBe(false)
    expect(isValidMcpServerId('myserver-')).toBe(false)
  })
})
