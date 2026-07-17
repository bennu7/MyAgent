import * as pty from 'node-pty'
import { app } from 'electron'
import type { WebContents } from 'electron'
import { randomUUID } from 'crypto'
import { resolve } from 'path'
import { existsSync } from 'fs'
import db from '../db'
import type {
  TerminalSpawnRequest,
  TerminalSessionInfo,
  TerminalRuntimeSession
} from './terminal-types'
import { maskSecrets } from './terminal-secrets'
import { RESPAWN_PREVIEW_BYTES, terminalLogPersister } from './terminal-log-persister'
import { getPromptInfo } from '../tools/terminal/terminal-output-parser'

export { maskSecrets } from './terminal-secrets'

const MAX_BUFFER_CHUNKS = 1000

class TerminalManager {
  private sessions: Map<string, TerminalRuntimeSession> = new Map()
  private orphanRecoveryDone = false
  /** Sessions closed via detachSession — onExit must not mark them "ended". */
  private intentionalDetachIds = new Set<string>()

  getSession(sessionId: string): TerminalRuntimeSession | undefined {
    return this.sessions.get(sessionId)
  }

  /**
   * Marks DB rows still "active" without a live PTY as detached (app restart).
   * Idempotent per process lifetime.
   */
  recoverOrphanedSessions(): void {
    if (this.orphanRecoveryDone) return
    this.orphanRecoveryDone = true
    try {
      const rows = db
        .prepare("SELECT id FROM terminal_sessions WHERE status = 'active'")
        .all() as Array<{ id: string }>
      for (const row of rows) {
        if (!this.sessions.has(row.id)) {
          db.prepare(
            "UPDATE terminal_sessions SET status = 'detached' WHERE id = ? AND status = 'active'"
          ).run(row.id)
        }
      }
    } catch (err) {
      console.error('[terminal] Failed orphan recovery:', err)
    }
  }

  /**
   * Spawns a new PTY session and returns its info.
   */
  spawn(request: TerminalSpawnRequest, webContents?: WebContents): TerminalSessionInfo {
    const { projectId, cwd, shell, cols = 80, rows = 24, title } = request

    const project = db.prepare('SELECT path, name FROM projects WHERE id = ?').get(projectId) as
      { path: string; name: string } | undefined

    if (!project) {
      throw new Error(`Project dengan ID ${projectId} tidak ditemukan`)
    }

    let safeCwd = project.path
    if (cwd) {
      const resolvedCwd = resolve(cwd)
      const resolvedProject = resolve(project.path)
      if (resolvedCwd === resolvedProject || resolvedCwd.startsWith(resolvedProject + '/')) {
        if (existsSync(resolvedCwd)) {
          safeCwd = resolvedCwd
        }
      }
    }

    let shellPath = shell
    if (!shellPath) {
      if (process.platform === 'win32') {
        shellPath = 'powershell.exe'
      } else {
        shellPath = process.env.SHELL || '/bin/zsh'
      }
    }

    const defaultPath =
      process.platform === 'darwin'
        ? `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin'}`
        : process.env.PATH

    const env = {
      ...process.env,
      PATH: defaultPath,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      PAGER: 'cat',
      PYTHONUNBUFFERED: '1',
      FORCE_COLOR: '1',
      npm_config_color: 'always'
    }

    const sessionId = randomUUID()
    const sessionTitle = title || `Terminal (${project.name})`

    const ptyProcess = pty.spawn(shellPath, [], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: safeCwd,
      env
    })

    const startedAt = new Date().toISOString()

    db.prepare(
      'INSERT INTO terminal_sessions (id, project_id, shell, cwd, status, title, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(sessionId, projectId, shellPath, safeCwd, 'active', sessionTitle, startedAt)

    const runtimeSession: TerminalRuntimeSession = {
      id: sessionId,
      ptyProcess,
      projectId,
      cwd: safeCwd,
      shell: shellPath,
      status: 'active',
      title: sessionTitle,
      startedAt,
      buffer: [],
      listeners: new Set()
    }

    if (webContents) {
      runtimeSession.listeners.add(webContents)
    }

    this.sessions.set(sessionId, runtimeSession)
    terminalLogPersister.track(sessionId)

    ptyProcess.onData((data) => {
      const cleanData = maskSecrets(data)

      runtimeSession.buffer.push(cleanData)
      if (runtimeSession.buffer.length > MAX_BUFFER_CHUNKS) {
        runtimeSession.buffer.shift()
      }
      runtimeSession.totalChunksPushed = (runtimeSession.totalChunksPushed || 0) + 1

      terminalLogPersister.append(sessionId, cleanData)

      for (const listener of runtimeSession.listeners) {
        if (!listener.isDestroyed()) {
          listener.send('terminal:data', { sessionId, data: cleanData })
        } else {
          runtimeSession.listeners.delete(listener)
        }
      }
    })

    ptyProcess.onExit(({ exitCode, signal }) => {
      console.log(`PTY Session ${sessionId} exited with code ${exitCode}, signal ${signal}`)

      // App-quit detach already flushed + marked detached — skip "ended"
      if (this.intentionalDetachIds.has(sessionId)) {
        this.intentionalDetachIds.delete(sessionId)
        this.sessions.delete(sessionId)
        return
      }

      runtimeSession.status = 'ended'

      const scrollbackPath = terminalLogPersister.finalize(sessionId, runtimeSession.buffer)
      const promptInfo = getPromptInfo(runtimeSession.buffer)
      const endedAt = new Date().toISOString()

      db.prepare(
        `UPDATE terminal_sessions
         SET status = ?, ended_at = ?, scrollback_path = COALESCE(?, scrollback_path),
             last_prompt = ?, last_prompt_at = ?
         WHERE id = ?`
      ).run(
        'ended',
        endedAt,
        scrollbackPath,
        promptInfo.currentPrompt || null,
        promptInfo.currentPrompt ? endedAt : null,
        sessionId
      )

      for (const listener of runtimeSession.listeners) {
        if (!listener.isDestroyed()) {
          listener.send('terminal:exit', { sessionId, exitCode, signal })
        }
      }

      this.sessions.delete(sessionId)
    })

    return {
      id: sessionId,
      projectId,
      shell: shellPath,
      cwd: safeCwd,
      status: 'active',
      pid: ptyProcess.pid,
      title: sessionTitle,
      startedAt
    }
  }

  /**
   * Detaches a live session: flush scrollback, mark DB detached, kill PTY without "ended".
   * Used on app quit so sessions can be restored after restart.
   */
  detachSession(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return

    const scrollbackPath = terminalLogPersister.finalize(sessionId, session.buffer)
    const promptInfo = getPromptInfo(session.buffer)
    const now = new Date().toISOString()

    this.intentionalDetachIds.add(sessionId)

    db.prepare(
      `UPDATE terminal_sessions
       SET status = 'detached', scrollback_path = COALESCE(?, scrollback_path),
           last_prompt = ?, last_prompt_at = ?, cwd = ?
       WHERE id = ?`
    ).run(scrollbackPath, promptInfo.currentPrompt || null, now, session.cwd, sessionId)

    try {
      session.listeners.clear()
      session.ptyProcess.kill()
    } catch {
      this.intentionalDetachIds.delete(sessionId)
    }

    this.sessions.delete(sessionId)
  }

  /**
   * Attaches a web contents listener to a running or detached session.
   * Detached sessions return file-backed scrollback (read-only).
   */
  attach(
    sessionId: string,
    webContents: WebContents
  ): { session: TerminalSessionInfo; buffer: string[] } {
    this.recoverOrphanedSessions()

    const session = this.sessions.get(sessionId)
    if (session) {
      session.listeners.add(webContents)
      return {
        session: {
          id: session.id,
          projectId: session.projectId,
          shell: session.shell,
          cwd: session.cwd,
          status: session.status,
          pid: session.ptyProcess.pid,
          title: session.title,
          startedAt: session.startedAt,
          scrollbackPath: undefined,
          lastPrompt: undefined
        },
        buffer: session.buffer
      }
    }

    const dbSession = db.prepare('SELECT * FROM terminal_sessions WHERE id = ?').get(sessionId) as
      | {
          id: string
          project_id: string
          shell: string
          cwd: string
          status: string
          title?: string
          started_at: string
          ended_at?: string | null
          scrollback_path?: string | null
          last_prompt?: string | null
        }
      | undefined

    if (!dbSession) {
      throw new Error(`Sesi terminal ${sessionId} tidak ditemukan`)
    }

    // Orphan active row → treat as detached
    let status = dbSession.status as TerminalSessionInfo['status']
    if (status === 'active') {
      db.prepare("UPDATE terminal_sessions SET status = 'detached' WHERE id = ?").run(sessionId)
      status = 'detached'
    }

    const buffer =
      status === 'detached' || status === 'ended'
        ? terminalLogPersister.readAsChunks(sessionId)
        : []

    return {
      session: {
        id: dbSession.id,
        projectId: dbSession.project_id,
        shell: dbSession.shell,
        cwd: dbSession.cwd,
        status,
        title: dbSession.title,
        startedAt: dbSession.started_at,
        endedAt: dbSession.ended_at,
        scrollbackPath: dbSession.scrollback_path ?? undefined,
        lastPrompt: dbSession.last_prompt ?? undefined
      },
      buffer
    }
  }

  detach(sessionId: string, webContents: WebContents): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.listeners.delete(webContents)
    }
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) {
      throw new Error(
        `Sesi aktif ${sessionId} tidak ditemukan untuk menulis data. Respawn the restored terminal first.`
      )
    }
    session.ptyProcess.write(data)
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      try {
        if (cols > 0 && rows > 0) {
          session.ptyProcess.resize(cols, rows)
        }
      } catch (err) {
        console.warn(`Gagal me-resize terminal ${sessionId}:`, err)
      }
    }
  }

  rename(sessionId: string, title: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.title = title
    }
    db.prepare('UPDATE terminal_sessions SET title = ? WHERE id = ?').run(title, sessionId)
  }

  kill(sessionId: string): { success: boolean } {
    const session = this.sessions.get(sessionId)
    if (session) {
      try {
        session.ptyProcess.kill()
        return { success: true }
      } catch (err) {
        console.error(`Gagal membunuh sesi PTY ${sessionId}:`, err)
        throw err
      }
    }

    // Detached / ended: mark ended and clear binding usefulness
    db.prepare('UPDATE terminal_sessions SET status = ?, ended_at = ? WHERE id = ?').run(
      'ended',
      new Date().toISOString(),
      sessionId
    )
    terminalLogPersister.untrack(sessionId)
    return { success: true }
  }

  /**
   * Lists sessions for a project. Includes live active and detached (restorable) rows.
   * Agent tools that need a live PTY should filter status === 'active' with pid.
   */
  list(projectId?: string): TerminalSessionInfo[] {
    this.recoverOrphanedSessions()

    let query = "SELECT * FROM terminal_sessions WHERE status IN ('active', 'detached')"
    const params: unknown[] = []

    if (projectId) {
      query += ' AND project_id = ?'
      params.push(projectId)
    }
    query += ' ORDER BY started_at DESC'

    const rows = db.prepare(query).all(...params) as Array<{
      id: string
      project_id: string
      shell: string
      cwd: string
      status: 'active' | 'detached' | 'ended'
      title?: string
      started_at: string
      ended_at: string | null
      scrollback_path?: string | null
      last_prompt?: string | null
    }>

    return rows.map((r) => {
      const live = this.sessions.get(r.id)
      if (live) {
        return {
          id: r.id,
          projectId: r.project_id,
          shell: r.shell,
          cwd: live.cwd,
          status: 'active' as const,
          pid: live.ptyProcess.pid,
          title: live.title || r.title,
          startedAt: r.started_at,
          endedAt: r.ended_at,
          lastPrompt: r.last_prompt ?? undefined,
          scrollbackPath: r.scrollback_path ?? undefined
        }
      }

      // DB says active but no PTY → detached
      if (r.status === 'active') {
        db.prepare("UPDATE terminal_sessions SET status = 'detached' WHERE id = ?").run(r.id)
      }

      return {
        id: r.id,
        projectId: r.project_id,
        shell: r.shell,
        cwd: r.cwd,
        status: 'detached' as const,
        title: r.title || `Terminal (${r.shell.split('/').pop()})`,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        lastPrompt: r.last_prompt ?? undefined,
        scrollbackPath: r.scrollback_path ?? undefined
      }
    })
  }

  readOutput(sessionId: string, lines?: number): string[] {
    const session = this.sessions.get(sessionId)
    if (session) {
      if (lines && lines > 0) {
        return session.buffer.slice(-lines)
      }
      return session.buffer
    }
    // Detached: serve file scrollback
    const chunks = terminalLogPersister.readAsChunks(sessionId)
    if (lines && lines > 0 && chunks.length > 0) {
      const text = chunks.join('')
      const lineArr = text.split('\n')
      return [lineArr.slice(-lines).join('\n')]
    }
    return chunks
  }

  getScrollback(sessionId: string): { sessionId: string; text: string; path: string | null } {
    const text = terminalLogPersister.read(sessionId)
    const path = existsSync(terminalLogPersister.getLogPath(sessionId))
      ? terminalLogPersister.getLogPath(sessionId)
      : null
    return { sessionId, text, path }
  }

  /**
   * Spawns a new live PTY from a detached session's metadata and injects
   * a short scrollback preview for visual continuity. Rebinds chat sessions
   * that pointed at the old id.
   */
  respawn(
    sessionId: string,
    webContents?: WebContents
  ): { session: TerminalSessionInfo; previousSessionId: string } {
    this.recoverOrphanedSessions()

    if (this.sessions.has(sessionId)) {
      throw new Error('Session is already live; no need to respawn')
    }

    const dbSession = db.prepare('SELECT * FROM terminal_sessions WHERE id = ?').get(sessionId) as
      | {
          id: string
          project_id: string
          shell: string
          cwd: string
          status: string
          title?: string
        }
      | undefined

    if (!dbSession) {
      throw new Error(`Session ${sessionId} not found`)
    }

    const preview = terminalLogPersister.read(sessionId, RESPAWN_PREVIEW_BYTES)
    const newSession = this.spawn(
      {
        projectId: dbSession.project_id,
        cwd: dbSession.cwd,
        shell: dbSession.shell,
        title: dbSession.title
      },
      webContents
    )

    // Inject preview into live buffer so attach/xterm can show history
    const live = this.sessions.get(newSession.id)
    if (live && preview) {
      const banner =
        '\r\n\x1b[90m── Restored scrollback (read-only history; shell is new) ──\x1b[0m\r\n'
      const footer = '\r\n\x1b[90m── New shell session ──\x1b[0m\r\n'
      live.buffer.push(banner, preview, footer)
    }

    // Close old detached row
    db.prepare("UPDATE terminal_sessions SET status = 'ended', ended_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      sessionId
    )

    // Rebind chat sessions that pointed at the detached terminal
    try {
      db.prepare(
        'UPDATE chat_sessions SET bound_terminal_session_id = ? WHERE bound_terminal_session_id = ?'
      ).run(newSession.id, sessionId)
    } catch (err) {
      console.warn('[terminal] Failed to rebind chat sessions after respawn:', err)
    }

    return { session: newSession, previousSessionId: sessionId }
  }

  /**
   * Flushes all live sessions to disk as detached, then kills PTYs (app quit).
   */
  destroyAll(): void {
    console.log('Detaching all active PTY sessions for restore...')
    const ids = [...this.sessions.keys()]
    for (const id of ids) {
      try {
        this.detachSession(id)
      } catch (err) {
        console.error(`Failed to detach session ${id}:`, err)
      }
    }
    this.sessions.clear()
  }
}

export const terminalManager = new TerminalManager()

if (app) {
  app.on('will-quit', () => {
    terminalManager.destroyAll()
  })
}
