import { randomUUID } from 'crypto'
import db from '../db'

export type McpLogLevel = 'info' | 'warn' | 'error'

export interface McpServerLogRow {
  id: string
  serverId: string
  level: McpLogLevel
  message: string
  metadata?: Record<string, unknown>
  createdAt: string
}

/** Soft cap per server so the table cannot grow without bound. */
const MAX_LOGS_PER_SERVER = 200

/**
 * Ring-buffer style persistence for MCP server events (connect, errors, calls).
 */
export class McpLogService {
  appendLog({
    serverId,
    level,
    message,
    metadata
  }: {
    serverId: string
    level: McpLogLevel
    message: string
    metadata?: Record<string, unknown>
  }): void {
    try {
      const id = randomUUID()
      const createdAt = new Date().toISOString()
      db.prepare(
        `INSERT INTO mcp_server_logs (id, server_id, level, message, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        serverId,
        level,
        message.slice(0, 4000),
        metadata ? JSON.stringify(metadata) : null,
        createdAt
      )
      this.prune(serverId)
    } catch (err) {
      // Logging must never break MCP runtime (table may be missing mid-migration).
      console.warn('[mcp-log] append failed:', err instanceof Error ? err.message : String(err))
    }
  }

  getLogs(serverId: string, limit = 50): McpServerLogRow[] {
    try {
      const rows = db
        .prepare(
          `SELECT id, server_id, level, message, metadata, created_at
           FROM mcp_server_logs
           WHERE server_id = ?
           ORDER BY created_at DESC
           LIMIT ?`
        )
        .all(serverId, Math.min(200, Math.max(1, limit))) as Array<{
        id: string
        server_id: string
        level: McpLogLevel
        message: string
        metadata: string | null
        created_at: string
      }>

      return rows.map((r) => ({
        id: r.id,
        serverId: r.server_id,
        level: r.level,
        message: r.message,
        metadata: r.metadata ? safeParse(r.metadata) : undefined,
        createdAt: r.created_at
      }))
    } catch {
      return []
    }
  }

  clearLogs(serverId: string): number {
    try {
      const result = db.prepare('DELETE FROM mcp_server_logs WHERE server_id = ?').run(serverId)
      return result.changes
    } catch {
      return 0
    }
  }

  private prune(serverId: string): void {
    db.prepare(
      `DELETE FROM mcp_server_logs
       WHERE server_id = ?
         AND id NOT IN (
           SELECT id FROM mcp_server_logs
           WHERE server_id = ?
           ORDER BY created_at DESC
           LIMIT ?
         )`
    ).run(serverId, serverId, MAX_LOGS_PER_SERVER)
  }
}

function safeParse(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    /* ignore */
  }
  return undefined
}

export const mcpLogService = new McpLogService()
