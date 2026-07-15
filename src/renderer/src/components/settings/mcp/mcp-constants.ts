export const MAX_LOGS_PER_SERVER = 200

export const MANAGED_MCP_API_KEY_SERVERS = new Set(['firecrawl'])

export const FIRECRAWL_DEFAULT_URL = 'https://mcp.firecrawl.dev/v2/mcp'

export function isManagedMcpApiKeyServer(serverId: string): boolean {
  return MANAGED_MCP_API_KEY_SERVERS.has(serverId)
}
