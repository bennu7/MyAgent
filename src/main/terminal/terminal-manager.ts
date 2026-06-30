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

const MAX_BUFFER_CHUNKS = 1000

export function maskSecrets(data: string): string {
  let masked = data
  // Mask Gemini keys (starts with AIzaSy)
  masked = masked.replace(/AIzaSy[A-Za-z0-9_-]{35}/g, '[GEMINI_API_KEY_MASKED]')
  // Mask OpenAI / OpenRouter keys (starts with sk-)
  masked = masked.replace(/sk-[A-Za-z0-9_-]{30,}/g, '[API_KEY_MASKED]')
  return masked
}

class TerminalManager {
  private sessions: Map<string, TerminalRuntimeSession> = new Map()

  getSession(sessionId: string): TerminalRuntimeSession | undefined {
    return this.sessions.get(sessionId)
  }

  /**
   * Spawns a new PTY session and returns its info.
   */
  spawn(request: TerminalSpawnRequest, webContents?: WebContents): TerminalSessionInfo {
    const { projectId, cwd, shell, cols = 80, rows = 24, title } = request

    // 1. Get project path for security and default cwd
    const project = db.prepare('SELECT path, name FROM projects WHERE id = ?').get(projectId) as
      | { path: string; name: string }
      | undefined

    if (!project) {
      throw new Error(`Project dengan ID ${projectId} tidak ditemukan`)
    }

    // 2. Validate cwd or default it to project path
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

    // 3. Determine shell executable
    let shellPath = shell
    if (!shellPath) {
      if (process.platform === 'win32') {
        shellPath = 'powershell.exe'
      } else {
        shellPath = process.env.SHELL || '/bin/zsh'
      }
    }

    // 4. Set environment
    // Production Electron app tidak mewarisi PATH dari user login shell.
    // Tambahkan path Homebrew agar tools seperti brew, zoxide, dll ditemukan
    // saat .zshrc di-source oleh PTY shell.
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

    // 5. Spawn PTY process
    const ptyProcess = pty.spawn(shellPath, [], {
      name: 'xterm-256color',
      cols,
      rows,
      cwd: safeCwd,
      env
    })

    const startedAt = new Date().toISOString()

    // 6. Record in SQLite db
    db.prepare(
      'INSERT INTO terminal_sessions (id, project_id, shell, cwd, status, title, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(sessionId, projectId, shellPath, safeCwd, 'active', sessionTitle, startedAt)

    // 7. Create runtime session object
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

    // 8. Bind data callback
    ptyProcess.onData((data) => {
      const cleanData = maskSecrets(data)

      // Add to ring buffer
      runtimeSession.buffer.push(cleanData)
      if (runtimeSession.buffer.length > MAX_BUFFER_CHUNKS) {
        runtimeSession.buffer.shift()
      }
      runtimeSession.totalChunksPushed = (runtimeSession.totalChunksPushed || 0) + 1

      // Broadcast to all attached webcontents
      for (const listener of runtimeSession.listeners) {
        if (!listener.isDestroyed()) {
          listener.send('terminal:data', { sessionId, data: cleanData })
        } else {
          runtimeSession.listeners.delete(listener)
        }
      }
    })

    // 9. Bind exit callback
    ptyProcess.onExit(({ exitCode, signal }) => {
      console.log(`PTY Session ${sessionId} exited with code ${exitCode}, signal ${signal}`)
      runtimeSession.status = 'ended'

      const endedAt = new Date().toISOString()
      db.prepare('UPDATE terminal_sessions SET status = ?, ended_at = ? WHERE id = ?').run(
        'ended',
        endedAt,
        sessionId
      )

      // Broadcast exit event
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
   * Attaches a web contents listener to a running session, sending it the replay buffer.
   */
  attach(
    sessionId: string,
    webContents: WebContents
  ): { session: TerminalSessionInfo; buffer: string[] } {
    const session = this.sessions.get(sessionId)
    if (!session) {
      // Return historical session from DB if ended
      const dbSession = db
        .prepare('SELECT * FROM terminal_sessions WHERE id = ?')
        .get(sessionId) as
        | {
            id: string
            project_id: string
            shell: string
            cwd: string
            status: string
            started_at: string
          }
        | undefined

      if (!dbSession) {
        throw new Error(`Sesi terminal ${sessionId} tidak ditemukan`)
      }

      return {
        session: {
          id: dbSession.id,
          projectId: dbSession.project_id,
          shell: dbSession.shell,
          cwd: dbSession.cwd,
          status: 'ended',
          startedAt: dbSession.started_at
        },
        buffer: []
      }
    }

    // Add renderer listener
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
        startedAt: session.startedAt
      },
      buffer: session.buffer
    }
  }

  /**
   * Unattaches a web contents listener from a running session.
   */
  detach(sessionId: string, webContents: WebContents): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.listeners.delete(webContents)
    }
  }

  /**
   * Writes data to the PTY process.
   */
  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) {
      throw new Error(`Sesi aktif ${sessionId} tidak ditemukan untuk menulis data`)
    }
    session.ptyProcess.write(data)
  }

  /**
   * Resizes the PTY process.
   */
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

  /**
   * Renames the terminal session title.
   */
  rename(sessionId: string, title: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.title = title
    }
    db.prepare('UPDATE terminal_sessions SET title = ? WHERE id = ?').run(title, sessionId)
  }

  /**
   * Kills/terminates the PTY process.
   */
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

    // Fallback: update DB status to ended if it's orphaned
    db.prepare('UPDATE terminal_sessions SET status = ?, ended_at = ? WHERE id = ?').run(
      'ended',
      new Date().toISOString(),
      sessionId
    )
    return { success: true }
  }

  /**
   * Lists all sessions, optionally filtered by projectId.
   */
  list(projectId?: string): TerminalSessionInfo[] {
    let query = "SELECT * FROM terminal_sessions WHERE status = 'active'"
    const params: any[] = []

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
    }>

    return rows.map((r) => {
      const activeSession = this.sessions.get(r.id)
      return {
        id: r.id,
        projectId: r.project_id,
        shell: r.shell,
        cwd: r.cwd,
        status: activeSession ? 'active' : 'ended', // force sync status
        pid: activeSession?.ptyProcess.pid,
        title: activeSession?.title || r.title || `Terminal Sesi (${r.shell.split('/').pop()})`,
        startedAt: r.started_at,
        endedAt: r.ended_at
      }
    })
  }

  /**
   * Reads output buffer for agent tool review.
   */
  readOutput(sessionId: string, lines?: number): string[] {
    const session = this.sessions.get(sessionId)
    if (!session) return []

    if (lines && lines > 0) {
      return session.buffer.slice(-lines)
    }
    return session.buffer
  }

  /**
   * Cleans up all active sessions on app exit.
   */
  destroyAll(): void {
    console.log('Cleaning up all active PTY sessions...')
    for (const session of this.sessions.values()) {
      try {
        session.ptyProcess.kill()
      } catch (e) {
        // ignore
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
