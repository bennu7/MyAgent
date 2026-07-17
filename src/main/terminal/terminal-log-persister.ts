import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { maskSecrets } from './terminal-secrets'

/** Keep at least this much scrollback on disk for restore after restart. */
export const MAX_SCROLLBACK_BYTES = 256 * 1024

/** Flush when pending buffered bytes since last flush exceed this. */
const FLUSH_BYTE_THRESHOLD = 32 * 1024

/** Periodic flush interval while a session is live. */
const FLUSH_INTERVAL_MS = 30_000

/** Tail bytes injected into a respawned shell for visual continuity. */
export const RESPAWN_PREVIEW_BYTES = 4 * 1024

interface PendingSession {
  chunks: string[]
  pendingBytes: number
  lastFlushAt: number
}

/**
 * File-backed scrollback for terminal sessions (Phase 13 M2).
 * Hot path stays in-memory; warm path flushes a masked tail under userData.
 */
class TerminalLogPersister {
  private pending = new Map<string, PendingSession>()
  private flushTimers = new Map<string, ReturnType<typeof setInterval>>()

  getLogDir(): string {
    const base = app?.getPath?.('userData') || join(process.cwd(), '.myagent-data')
    return join(base, 'terminal-logs')
  }

  getLogPath(sessionId: string): string {
    return join(this.getLogDir(), `${sessionId}.log`)
  }

  ensureLogDir(): void {
    const dir = this.getLogDir()
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
  }

  /**
   * Starts periodic flush for a live session (idempotent).
   */
  track(sessionId: string): void {
    if (this.flushTimers.has(sessionId)) return
    if (!this.pending.has(sessionId)) {
      this.pending.set(sessionId, { chunks: [], pendingBytes: 0, lastFlushAt: Date.now() })
    }
    const timer = setInterval(() => {
      this.flush(sessionId)
    }, FLUSH_INTERVAL_MS)
    // Don't keep process alive solely for flush timers
    if (typeof timer === 'object' && 'unref' in timer) {
      timer.unref()
    }
    this.flushTimers.set(sessionId, timer)
  }

  /**
   * Appends masked output and flushes when the byte threshold is hit.
   */
  append(sessionId: string, data: string): void {
    const masked = maskSecrets(data)
    let entry = this.pending.get(sessionId)
    if (!entry) {
      entry = { chunks: [], pendingBytes: 0, lastFlushAt: Date.now() }
      this.pending.set(sessionId, entry)
      this.track(sessionId)
    }
    entry.chunks.push(masked)
    entry.pendingBytes += masked.length
    if (entry.pendingBytes >= FLUSH_BYTE_THRESHOLD) {
      this.flush(sessionId)
    }
  }

  /**
   * Writes the combined in-memory + pending tail to disk (max MAX_SCROLLBACK_BYTES).
   * Pass liveBuffer from the PTY ring buffer for a full consistent snapshot.
   */
  flush(sessionId: string, liveBuffer?: string[]): string | null {
    try {
      this.ensureLogDir()
      const path = this.getLogPath(sessionId)
      const entry = this.pending.get(sessionId)
      const live = liveBuffer?.join('') ?? ''
      const pending = entry?.chunks.join('') ?? ''

      // Prefer live ring buffer as source of truth; append unflushed pending if any gap.
      let combined = live + pending
      if (combined.length > MAX_SCROLLBACK_BYTES) {
        combined = combined.slice(combined.length - MAX_SCROLLBACK_BYTES)
      }

      // Merge with existing file so we don't lose older tail if live buffer is short
      if (existsSync(path) && live.length < MAX_SCROLLBACK_BYTES) {
        try {
          const existing = readFileSync(path, 'utf-8')
          combined = existing + pending
          if (combined.length > MAX_SCROLLBACK_BYTES) {
            combined = combined.slice(combined.length - MAX_SCROLLBACK_BYTES)
          }
          // If live buffer is longer/more complete, prefer it
          if (live.length >= existing.length * 0.5) {
            combined = live.length > MAX_SCROLLBACK_BYTES ? live.slice(-MAX_SCROLLBACK_BYTES) : live
            if (pending) {
              combined = (combined + pending).slice(-MAX_SCROLLBACK_BYTES)
            }
          }
        } catch {
          // fall through with live+pending
        }
      } else if (!live && pending) {
        combined = pending
        if (existsSync(path)) {
          try {
            const existing = readFileSync(path, 'utf-8')
            combined = (existing + pending).slice(-MAX_SCROLLBACK_BYTES)
          } catch {
            /* ignore */
          }
        }
      }

      if (!combined) return existsSync(path) ? path : null

      writeFileSync(path, combined, 'utf-8')
      if (entry) {
        entry.chunks = []
        entry.pendingBytes = 0
        entry.lastFlushAt = Date.now()
      }
      return path
    } catch (err) {
      console.error(`[terminal-log] Failed to flush session ${sessionId}:`, err)
      return null
    }
  }

  /**
   * Reads scrollback from disk (masked content already on write).
   */
  read(sessionId: string, maxBytes = MAX_SCROLLBACK_BYTES): string {
    const path = this.getLogPath(sessionId)
    if (!existsSync(path)) return ''
    try {
      const content = readFileSync(path, 'utf-8')
      if (content.length <= maxBytes) return content
      return content.slice(content.length - maxBytes)
    } catch (err) {
      console.error(`[terminal-log] Failed to read session ${sessionId}:`, err)
      return ''
    }
  }

  /**
   * Returns scrollback as chunk array suitable for xterm replay.
   */
  readAsChunks(sessionId: string, maxBytes = MAX_SCROLLBACK_BYTES): string[] {
    const text = this.read(sessionId, maxBytes)
    if (!text) return []
    // Single chunk is fine for attach replay; split large tails for smoother UI
    if (text.length <= 16_384) return [text]
    const chunks: string[] = []
    const size = 16_384
    for (let i = 0; i < text.length; i += size) {
      chunks.push(text.slice(i, i + size))
    }
    return chunks
  }

  untrack(sessionId: string): void {
    const timer = this.flushTimers.get(sessionId)
    if (timer) {
      clearInterval(timer)
      this.flushTimers.delete(sessionId)
    }
    this.pending.delete(sessionId)
  }

  /**
   * Final flush then stop tracking (app quit or session end).
   */
  finalize(sessionId: string, liveBuffer?: string[]): string | null {
    const path = this.flush(sessionId, liveBuffer)
    this.untrack(sessionId)
    return path
  }
}

export const terminalLogPersister = new TerminalLogPersister()
