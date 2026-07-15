import { describe, it, expect, vi, beforeEach } from 'vitest'

// Bun does not hoist vi.mock, so static imports of the module under test
// run before mocks register. Mock the leaf native module (better-sqlite3)
// so db.ts loads without crashing, and use a dynamic import at test time
// so the mock is registered before the module graph is evaluated.
const mockGet = vi.fn()
const mockAll = vi.fn()
const mockRun = vi.fn()

vi.mock('better-sqlite3', () => ({
  default: class {
    prepare(): unknown {
      return { get: mockGet, all: mockAll, run: mockRun }
    }
    pragma(): void {
      // mock sqlite pragma
    }
  }
}))

function makeRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'test',
    name: 'Test Server',
    description: null,
    enabled: 1,
    transport: 'http',
    url: 'https://example.com/mcp',
    command: null,
    args: null,
    cwd: null,
    headers: null,
    env: null,
    allowed_tools: null,
    disabled_tools: null,
    timeout_ms: 30000,
    sort_order: 0,
    is_builtin: 0,
    created_at: 'now',
    updated_at: 'now',
    ...overrides
  }
}

describe('McpServerService (P1 CRUD)', () => {
  let service: import('../mcp-server-service').McpServerService
  beforeEach(async () => {
    vi.clearAllMocks()
    const mod = await import('../mcp-server-service')
    service = mod.mcpServerService
  })

  it('listServers returns mapped configs', () => {
    mockAll.mockReturnValue([makeRow(), makeRow({ id: 'c7', is_builtin: 1 })])
    const servers = service.listServers()
    expect(servers).toHaveLength(2)
    expect(servers[0].id).toBe('test')
    expect(servers[1].isBuiltin).toBe(true)
    expect(servers[1].enabled).toBe(true)
  })

  it('getServer returns config or undefined', () => {
    mockGet.mockReturnValue(makeRow({ id: 'test' }))
    expect(service.getServer('test')?.id).toBe('test')
    mockGet.mockReturnValue(undefined)
    expect(service.getServer('missing')).toBeUndefined()
  })

  it('isEnabled reads enabled column', () => {
    mockGet.mockReturnValue({ enabled: 1 })
    expect(service.isEnabled('test')).toBe(true)
    mockGet.mockReturnValue({ enabled: 0 })
    expect(service.isEnabled('test')).toBe(false)
    mockGet.mockReturnValue(undefined)
    expect(service.isEnabled('test')).toBe(false)
  })

  it('addServer inserts and returns config', () => {
    mockGet.mockReturnValueOnce(undefined) // existence check
    mockGet.mockReturnValueOnce({ max_sort: 0 }) // nextSortOrder
    mockGet.mockReturnValueOnce(makeRow({ id: 'new' })) // after insert
    mockRun.mockReturnValue({ changes: 1 })

    const cfg = service.addServer({
      id: 'new',
      name: 'New Server',
      transport: 'http',
      url: 'https://new.com/mcp'
    })
    expect(cfg.id).toBe('new')
    expect(mockRun).toHaveBeenCalled()
  })

  it('addServer throws on duplicate id', () => {
    mockGet.mockReturnValue(makeRow({ id: 'dup' }))
    expect(() => service.addServer({ id: 'dup', name: 'x', transport: 'http' })).toThrow(
      /already exists/
    )
  })

  it('updateServer updates fields and returns config', () => {
    mockGet.mockReturnValue(makeRow({ id: 'upd' })) // exists
    mockRun.mockReturnValue({ changes: 1 })
    mockGet.mockReturnValue(makeRow({ id: 'upd', name: 'Updated' })) // after update

    const cfg = service.updateServer('upd', { name: 'Updated' })
    expect(cfg?.name).toBe('Updated')
    expect(mockRun).toHaveBeenCalled()
  })

  it('updateServer returns null for missing server', () => {
    mockGet.mockReturnValue(undefined)
    expect(service.updateServer('nope', { name: 'x' })).toBeNull()
  })

  it('removeServer deletes non-builtin', () => {
    mockGet.mockReturnValue(makeRow({ id: 'rm', is_builtin: 0 }))
    mockRun.mockReturnValue({ changes: 1 })
    expect(service.removeServer('rm')).toBe(true)
    expect(mockRun).toHaveBeenCalled()
  })

  it('removeServer throws on builtin', () => {
    mockGet.mockReturnValue(makeRow({ id: 'c7', is_builtin: 1 }))
    expect(() => service.removeServer('c7')).toThrow(/built-in/)
  })

  it('setEnabled updates enabled flag', () => {
    mockRun.mockReturnValue({ changes: 1 })
    expect(service.setEnabled('x', false)).toBe(true)
    expect(mockRun).toHaveBeenCalled()
  })

  it('isContext7Enabled delegates to isEnabled', () => {
    mockGet.mockReturnValue({ enabled: 1 })
    expect(service.isContext7Enabled()).toBe(true)
  })
})
