import { describe, it, expect } from 'vitest'
import { hasMcpIntent } from '../mcp-intent'

describe('hasMcpIntent', () => {
  it('returns true for explicit MCP administration prompts', () => {
    expect(hasMcpIntent('daftar MCP server yang aktif')).toBe(true)
    expect(hasMcpIntent('tambah mcp server baru')).toBe(true)
  })

  it('returns false for vague server questions', () => {
    expect(hasMcpIntent('server apa yang aktif?')).toBe(false)
    expect(hasMcpIntent('jelaskan struktur project ini')).toBe(false)
  })

  it('returns true for MCP setup phrasing without the literal word order "mcp server"', () => {
    expect(hasMcpIntent('setup mcp firecrawl untuk project ini')).toBe(true)
    expect(hasMcpIntent('tambahin firecrawl mcp di project ini')).toBe(true)
  })

  it('returns true when user provides a Firecrawl API key for setup', () => {
    expect(
      hasMcpIntent("tambahkan MCP firecrawl dan ini adalah API KEY => 'fc-abc' dan test koneksi")
    ).toBe(true)
  })
})
