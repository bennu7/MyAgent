export type McpAuthProfileType = 'bearer'

export interface McpAuthProfile {
  serverId: string
  storageKey: string
  secretRef: string
  headerTemplate: Record<string, string>
  keyPattern: RegExp
  displayName: string
}

const FIRECRAWL_API_KEY_RE = /^fc-[a-zA-Z0-9-]+$/

export const MCP_AUTH_PROFILES: Record<string, McpAuthProfile> = {
  firecrawl: {
    serverId: 'firecrawl',
    storageKey: 'firecrawl-api-key',
    secretRef: '$FIRECRAWL_API_KEY',
    headerTemplate: { Authorization: 'Bearer $FIRECRAWL_API_KEY' },
    keyPattern: FIRECRAWL_API_KEY_RE,
    displayName: 'Firecrawl'
  }
}

/**
 * Returns the auth profile for a server when API keys are managed via safe storage.
 */
export function getMcpAuthProfile(serverId: string): McpAuthProfile | undefined {
  return MCP_AUTH_PROFILES[serverId]
}

/**
 * Extracts a raw API key from Authorization header value when stored in plaintext.
 */
export function extractBearerApiKey(headerValue: string): string | null {
  const token = headerValue.replace(/^Bearer\s+/i, '').trim()
  if (!token || token.startsWith('$')) return null
  return token
}
