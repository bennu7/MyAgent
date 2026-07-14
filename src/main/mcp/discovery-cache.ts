import db from '../db'
import { hasMcpIntent } from './mcp-intent'

/** Default TTL before agent preparer skips live MCP discovery (5 minutes). */
export const MCP_DISCOVERY_TTL_MS = 5 * 60 * 1000

export interface ShouldRediscoverMcpServerInput {
  serverId: string
  prompt?: string
  force?: boolean
  ttlMs?: number
}

/**
 * Parses `discovered_at` values from SQLite (UTC datetime) or ISO strings.
 */
export function parseDiscoveryTimestamp(raw: string): number {
  const trimmed = raw.trim()
  if (!trimmed) return Number.NaN

  if (trimmed.includes('T')) {
    const hasZone = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed)
    return new Date(hasZone ? trimmed : `${trimmed}Z`).getTime()
  }

  return new Date(`${trimmed.replace(' ', 'T')}Z`).getTime()
}

/**
 * Returns the newest cache timestamp for a server, or null when no rows exist.
 */
export function getServerDiscoveryCachedAt(serverId: string): string | null {
  try {
    const row = db
      .prepare(
        `SELECT MAX(discovered_at) AS cached_at
         FROM mcp_tools_cache
         WHERE server_id = ?`
      )
      .get(serverId) as { cached_at: string | null } | undefined
    return row?.cached_at ?? null
  } catch {
    return null
  }
}

export function isServerDiscoveryCacheEmpty(serverId: string): boolean {
  return getServerDiscoveryCachedAt(serverId) === null
}

/**
 * True when cached tool metadata is younger than `ttlMs`.
 * Empty cache is never considered fresh.
 */
export function isServerDiscoveryCacheFresh({
  serverId,
  ttlMs = MCP_DISCOVERY_TTL_MS
}: {
  serverId: string
  ttlMs?: number
}): boolean {
  const cachedAt = getServerDiscoveryCachedAt(serverId)
  if (!cachedAt) return false

  const discoveredMs = parseDiscoveryTimestamp(cachedAt)
  if (Number.isNaN(discoveredMs)) return false

  const ageMs = Date.now() - discoveredMs
  return ageMs >= 0 && ageMs < ttlMs
}

/**
 * Drops cached tool rows so the next discovery pass reconnects to the server.
 * Called after config mutations and manual invalidation from Settings IPC.
 */
export function invalidateServerDiscoveryCache(serverId: string): void {
  try {
    db.prepare('DELETE FROM mcp_tools_cache WHERE server_id = ?').run(serverId)
  } catch (err) {
    console.warn(
      `[MCP cache] Failed to invalidate discovery cache for "${serverId}":`,
      err instanceof Error ? err.message : String(err)
    )
  }
}

/**
 * Decides whether preparer should run a live discover/connect for this server.
 *
 * Rediscover when forced, when the prompt has MCP intent, when cache is empty,
 * or when cache is older than the TTL. Otherwise reuse SQLite cache only.
 */
export function shouldRediscoverMcpServer({
  serverId,
  prompt,
  force = false,
  ttlMs = MCP_DISCOVERY_TTL_MS
}: ShouldRediscoverMcpServerInput): boolean {
  if (force) return true
  if (hasMcpIntent(prompt)) return true
  if (isServerDiscoveryCacheEmpty(serverId)) return true
  return !isServerDiscoveryCacheFresh({ serverId, ttlMs })
}
