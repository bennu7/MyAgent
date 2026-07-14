/**
 * Detects when the user prompt is explicitly about MCP Hub administration
 * or MCP server/tool status (not generic "server" questions).
 */
export function hasMcpIntent(prompt?: string): boolean {
  if (!prompt) return false
  const normalized = prompt.toLowerCase()

  const mentionsMcp =
    normalized.includes('mcp') ||
    normalized.includes('plugin') ||
    normalized.includes('mcp-server') ||
    normalized.includes('mcp server') ||
    normalized.includes('mcp hub') ||
    normalized.includes('mcp tool') ||
    normalized.includes('mcp_') ||
    normalized.includes('mcp config') ||
    normalized.includes('mcp.json') ||
    normalized.includes('.myagent/mcp')

  const administrationIntent =
    normalized.includes('aktif mcp') ||
    normalized.includes('daftar mcp') ||
    normalized.includes('tambah mcp') ||
    normalized.includes('tambahin mcp') ||
    normalized.includes('tambahkan mcp') ||
    normalized.includes('setup mcp') ||
    normalized.includes('integrasi mcp') ||
    normalized.includes('register mcp') ||
    normalized.includes('install mcp') ||
    normalized.includes('add mcp') ||
    normalized.includes('mcp baru') ||
    normalized.includes('buat mcp') ||
    normalized.includes('buatkan mcp') ||
    normalized.includes('delete mcp') ||
    normalized.includes('hapus mcp')

  const firecrawlSetupIntent =
    normalized.includes('firecrawl') &&
    (normalized.includes('tambah') ||
      normalized.includes('tambahin') ||
      normalized.includes('tambahkan') ||
      normalized.includes('add') ||
      normalized.includes('setup') ||
      normalized.includes('integrasi') ||
      normalized.includes('install') ||
      normalized.includes('register') ||
      normalized.includes('api key') ||
      normalized.includes('apikey') ||
      normalized.includes('api-key'))

  return mentionsMcp || administrationIntent || firecrawlSetupIntent
}
