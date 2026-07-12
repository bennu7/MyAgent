import { describe, it, expect } from 'vitest'
import {
  isExternalToolName,
  isWebToolName,
  normalizeWebBudgetQuery,
  normalizeWebBudgetUrl
} from '../web-budget'

describe('isExternalToolName (P1)', () => {
  it('returns true for web tools', () => {
    expect(isExternalToolName('webResearch')).toBe(true)
    expect(isExternalToolName('webFetch')).toBe(true)
  })

  it('returns true for context7 MCP tools', () => {
    expect(isExternalToolName('context7_resolve_library_id')).toBe(true)
    expect(isExternalToolName('context7_query_docs')).toBe(true)
  })

  it('returns true for user-added mcp_* prefixed tools', () => {
    expect(isExternalToolName('mcp_exa_search')).toBe(true)
    expect(isExternalToolName('mcp_csv_tools_preview_csv')).toBe(true)
    expect(isExternalToolName('mcp_my_server_any_tool')).toBe(true)
  })

  it('returns false for internal filesystem/read tools', () => {
    expect(isExternalToolName('readFile')).toBe(false)
    expect(isExternalToolName('readFileLines')).toBe(false)
    expect(isExternalToolName('grepFile')).toBe(false)
  })

  it('returns false for terminal/git/write tools', () => {
    expect(isExternalToolName('terminal_exec')).toBe(false)
    expect(isExternalToolName('gitStatus')).toBe(false)
    expect(isExternalToolName('editFile')).toBe(false)
  })

  it('is a superset of isWebToolName', () => {
    for (const name of ['webResearch', 'webFetch', 'context7_resolve_library_id', 'mcp_x_y']) {
      if (isExternalToolName(name)) {
        // web tools are also web tool names; mcp/context7 are not
        if (name === 'webResearch' || name === 'webFetch') {
          expect(isWebToolName(name)).toBe(true)
        } else {
          expect(isWebToolName(name)).toBe(false)
        }
      }
    }
  })
})

describe('normalizeWebBudgetQuery', () => {
  it('normalizes whitespace and case', () => {
    expect(normalizeWebBudgetQuery('  React   Hooks ')).toBe('react hooks')
    expect(normalizeWebBudgetQuery('')).toBeNull()
  })
})

describe('normalizeWebBudgetUrl', () => {
  it('strips hash and normalizes', () => {
    expect(normalizeWebBudgetUrl('https://example.com/page#section')).toBe(
      'https://example.com/page'
    )
    expect(normalizeWebBudgetUrl('')).toBeNull()
  })
})
