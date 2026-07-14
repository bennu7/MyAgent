import { getApiKey, saveApiKey } from '../safe-storage'
import { mcpServerService } from '../services/mcp-server-service'
import { extractBearerApiKey, getMcpAuthProfile, type McpAuthProfile } from './auth-profiles'
import type { McpServerConfig } from './types'

export interface McpApiKeyStatus {
  configured: boolean
  masked: string | null
}

/** Mask an API key for display: first 8 + bullets + last 4. */
export function maskMcpApiKey(key: string): string {
  if (!key || key.length <= 12) return '••••••••••••'
  return `${key.slice(0, 8)}${'•'.repeat(Math.min(key.length - 12, 20))}${key.slice(-4)}`
}

function headerUsesSecretRef(
  headers: Record<string, string> | undefined,
  profile: McpAuthProfile
): boolean {
  if (!headers) return false
  for (const [key, templateValue] of Object.entries(profile.headerTemplate)) {
    if (headers[key] === templateValue) return true
  }
  return false
}

function extractPlaintextKeyFromHeaders(
  headers: Record<string, string> | undefined,
  profile: McpAuthProfile
): string | null {
  if (!headers) return null

  for (const [headerName, templateValue] of Object.entries(profile.headerTemplate)) {
    const current = headers[headerName]
    if (!current || current === templateValue) continue

    if (templateValue.includes('Bearer')) {
      const bearer = extractBearerApiKey(current)
      if (bearer && profile.keyPattern.test(bearer)) return bearer
    } else if (profile.keyPattern.test(current)) {
      return current
    }
  }

  return null
}

/**
 * Moves plaintext API keys from SQLite headers into encrypted safe storage and
 * replaces headers with secret references.
 */
export function migratePlaintextMcpApiKey(serverId: string): boolean {
  const profile = getMcpAuthProfile(serverId)
  const server = mcpServerService.getServer(serverId)
  if (!profile || !server) return false

  if (headerUsesSecretRef(server.headers, profile)) {
    return false
  }

  const plaintextKey = extractPlaintextKeyFromHeaders(server.headers, profile)
  if (!plaintextKey) return false

  saveApiKey(plaintextKey, profile.storageKey)
  mcpServerService.updateServer(serverId, { headers: { ...profile.headerTemplate } })
  console.log(`[MCP API Key] Migrated plaintext key for "${serverId}" to safe storage`)
  return true
}

/**
 * Returns whether a managed MCP API key exists in safe storage.
 */
export function getMcpApiKeyStatus(serverId: string): McpApiKeyStatus {
  const profile = getMcpAuthProfile(serverId)
  if (!profile) {
    return { configured: false, masked: null }
  }

  migratePlaintextMcpApiKey(serverId)

  const key = getApiKey(profile.storageKey)
  if (!key) {
    return { configured: false, masked: null }
  }

  return { configured: true, masked: maskMcpApiKey(key) }
}

/**
 * Persists an MCP server API key to safe storage and updates header secret refs.
 */
export function saveMcpApiKey(serverId: string, apiKey: string): void {
  const profile = getMcpAuthProfile(serverId)
  if (!profile) {
    throw new Error(`MCP server "${serverId}" does not support managed API keys`)
  }

  const trimmed = apiKey.trim()
  if (!trimmed) {
    saveApiKey('', profile.storageKey)
    mcpServerService.updateServer(serverId, { headers: { ...profile.headerTemplate } })
    return
  }

  if (!profile.keyPattern.test(trimmed)) {
    throw new Error(`Invalid API key format for ${profile.displayName}`)
  }

  saveApiKey(trimmed, profile.storageKey)
  mcpServerService.updateServer(serverId, { headers: { ...profile.headerTemplate } })
}

/**
 * Strips sensitive header values before sending MCP config to the renderer.
 */
export function sanitizeMcpServerForRenderer(server: McpServerConfig): McpServerConfig & {
  apiKeyConfigured?: boolean
} {
  const profile = getMcpAuthProfile(server.id)
  if (!profile) {
    return { ...server }
  }

  const status = getMcpApiKeyStatus(server.id)
  const sanitizedHeaders = { ...profile.headerTemplate }

  return {
    ...server,
    headers: sanitizedHeaders,
    apiKeyConfigured: status.configured
  }
}
