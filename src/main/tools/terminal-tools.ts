import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'
import { terminalManager } from '../terminal/terminal-manager'
import db from '../db'

const TERMINAL_TOOLS: ToolDefinition[] = [
  {
    name: 'terminal_list_sessions',
    description:
      'Mendapatkan daftar semua sesi terminal aktif untuk proyek saat ini beserta judul dan cuplikan outputnya.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'terminal_exec',
    description:
      'Menjalankan perintah shell di dalam terminal proyek aktif. Keadaan direktori dan environment akan bertahan antar pemanggilan.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Perintah shell yang ingin dijalankan (contoh: "ls -la", "bun run build").'
        },
        timeout: {
          type: 'number',
          description: 'Batas waktu eksekusi dalam milidetik. Default: 30000 (30 detik).'
        },
        sessionId: {
          type: 'string',
          description:
            'ID sesi terminal aktif untuk menjalankan perintah. Jika kosong, akan menggunakan terminal aktif pertama.'
        }
      },
      required: ['command']
    }
  },
  {
    name: 'terminal_read_output',
    description: 'Membaca baris output terbaru dari sesi terminal aktif.',
    parameters: {
      type: 'object',
      properties: {
        lines: {
          type: 'number',
          description: 'Jumlah baris output terbaru yang ingin dibaca. Default: 100.'
        },
        sessionId: {
          type: 'string',
          description:
            'ID sesi terminal aktif untuk membaca output. Jika kosong, akan menggunakan terminal aktif pertama.'
        }
      }
    }
  },
  {
    name: 'terminal_send_input',
    description:
      'Mengirimkan input mentah ke terminal interaktif yang sedang berjalan (seperti menulis "y" atau mengirimkan Ctrl+C via "\\u0003").',
    parameters: {
      type: 'object',
      properties: {
        input: {
          type: 'string',
          description: 'Karakter input mentah yang akan dikirimkan ke stdin terminal.'
        },
        sessionId: {
          type: 'string',
          description:
            'ID sesi terminal aktif untuk mengirim input. Jika kosong, akan menggunakan terminal aktif pertama.'
        }
      },
      required: ['input']
    }
  }
]

/**
 * Helper to resolve, validate or spawn a terminal session.
 */
function resolveSession(sessionId: string | undefined, projectRoot: string): string {
  const project = db.prepare('SELECT id, name FROM projects WHERE path = ?').get(projectRoot) as
    | { id: string; name: string }
    | undefined

  if (!project) {
    throw new Error(`Project di path ${projectRoot} tidak ditemukan`)
  }

  const activeSessions = terminalManager.list(project.id).filter((s) => s.status === 'active')

  if (sessionId) {
    const found = activeSessions.find((s) => s.id === sessionId)
    if (!found) {
      throw new Error(`Sesi terminal aktif dengan ID ${sessionId} tidak ditemukan untuk proyek ini`)
    }
    return sessionId
  }

  if (activeSessions.length > 0) {
    return activeSessions[0].id
  }

  const session = terminalManager.spawn({
    projectId: project.id,
    cwd: projectRoot,
    title: `Agent Terminal (${project.name})`
  })

  return session.id
}

/**
 * Tool Handler: terminal_exec
 * Runs command on PTY and waits for exit code or sentinel callback.
 */
async function handleTerminalExec(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const command = String(args.command ?? '')
  if (!command) return { error: 'Parameter "command" wajib diisi' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia di context' }

  const timeoutMs = Number(args.timeout ?? 30000)
  const sessionIdArg = args.sessionId ? String(args.sessionId) : undefined

  try {
    const sessionId = resolveSession(sessionIdArg, projectRoot)

    // Wait for output sentinel matching: __CMD_FINISHED_CODE_(\d+)__
    return new Promise((resolvePromise) => {
      let outputBuffer = ''
      let resolved = false

      const cleanup = () => {
        resolved = true
        // Unbind or stop tracking this specific callback if we had custom listeners.
        // PTY data will continue flowing normally to other listeners.
      }

      // 1. Setup timeout
      const timeoutTimer = setTimeout(() => {
        if (resolved) return
        cleanup()
        resolvePromise({
          success: false,
          error: `Eksekusi perintah timeout setelah ${timeoutMs / 1000} detik.`,
          output: outputBuffer.slice(-10000), // Return tail of output
          timedOut: true,
          sessionId
        })
      }, timeoutMs)

      // 2. We hook into the data stream via a temporary observer.
      // Since terminalManager broadcasts to webContents, we can read the manager's buffer
      // or track it via a runtime listener if needed.
      // However, to make this robust, we can poll the manager's buffer periodically or hook into the session.
      // Let's implement a listener/callback mechanism in terminalManager or check session data.
      // Even simpler: since javascript is single-threaded in Electron's main process,
      // we can subscribe to data events or inspect the buffer.
      // Let's inspect the buffer length, or poll the buffer every 100ms.
      // Polling is very simple and doesn't require modifying node-pty events.
      // Wait, polling is simple, but we should make sure we read only new data.
      // Let's poll the runtime session's buffer.
      const session = (terminalManager as any).sessions.get(sessionId)
      if (!session) {
        clearTimeout(timeoutTimer)
        resolvePromise({ error: 'Sesi terminal tidak ditemukan' })
        return
      }

      const initialBufferLength = session.buffer.length
      let lastCheckedIndex = initialBufferLength

      // We'll write the command followed by the exit code echo sentinel
      const sentinel = `__CMD_FINISHED_CODE_${Math.random().toString(36).slice(2)}__`

      // Send the command and command status echo
      // We wrap command with parentheses to isolate it and get exit code safely
      const fullCommand = `(${command}); echo ""; echo "${sentinel}_$?"\r`

      terminalManager.write(sessionId, fullCommand)

      const intervalTimer = setInterval(() => {
        if (resolved) {
          clearInterval(intervalTimer)
          return
        }

        // Read new data in buffer
        const currentBuffer = session.buffer
        if (currentBuffer.length > lastCheckedIndex) {
          const newData = currentBuffer.slice(lastCheckedIndex).join('')
          outputBuffer += newData
          lastCheckedIndex = currentBuffer.length

          // Check if sentinel is in output
          const match = outputBuffer.match(new RegExp(`${sentinel}_(\\d+)`))
          if (match) {
            clearTimeout(timeoutTimer)
            clearInterval(intervalTimer)
            cleanup()

            const exitCode = parseInt(match[1], 10)
            // Strip the sentinel and command echoing if possible, or just return clean output
            const cleanOutput = outputBuffer
              .replace(new RegExp(`\\r?\\n?${sentinel}_\\d+\\r?\\n?`), '')
              .trim()

            resolvePromise({
              success: exitCode === 0,
              exitCode,
              output: cleanOutput,
              sessionId
            })
          }
        }

        // If session was killed
        if (session.status !== 'active') {
          clearTimeout(timeoutTimer)
          clearInterval(intervalTimer)
          cleanup()
          resolvePromise({
            success: false,
            error: 'Sesi terminal keluar/mati selama eksekusi.',
            output: outputBuffer,
            sessionId
          })
        }
      }, 100)
    })
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Tool Handler: terminal_list_sessions
 */
function handleTerminalListSessions(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
      | { id: string }
      | undefined

    if (!project) return { error: `Project di path ${projectRoot} tidak ditemukan` }

    const activeSessions = terminalManager.list(project.id).filter((s) => s.status === 'active')
    const list = activeSessions.map((s) => {
      const recentOutput = terminalManager.readOutput(s.id, 5).join('\n')
      return {
        id: s.id,
        title: s.title,
        cwd: s.cwd,
        shell: s.shell,
        startedAt: s.startedAt,
        recentOutput
      }
    })

    return {
      sessions: list,
      count: list.length
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Tool Handler: terminal_read_output
 */
function handleTerminalReadOutput(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  const lines = Number(args.lines ?? 100)
  const sessionIdArg = args.sessionId ? String(args.sessionId) : undefined

  try {
    const sessionId = resolveSession(sessionIdArg, projectRoot)
    const outputLines = terminalManager.readOutput(sessionId, lines)
    return {
      sessionId,
      lines: outputLines,
      count: outputLines.length
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Tool Handler: terminal_send_input
 */
function handleTerminalSendInput(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const input = String(args.input ?? '')
  if (!input) return { error: 'Parameter "input" wajib diisi' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  const sessionIdArg = args.sessionId ? String(args.sessionId) : undefined

  try {
    const sessionId = resolveSession(sessionIdArg, projectRoot)
    terminalManager.write(sessionId, input)
    return {
      success: true,
      sessionId
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

export function registerTerminalTools(): void {
  TERMINAL_TOOLS.forEach((tool) => {
    switch (tool.name) {
      case 'terminal_list_sessions':
        toolRegistry.register(tool, handleTerminalListSessions)
        break
      case 'terminal_exec':
        toolRegistry.register(tool, handleTerminalExec as any)
        break
      case 'terminal_read_output':
        toolRegistry.register(tool, handleTerminalReadOutput)
        break
      case 'terminal_send_input':
        toolRegistry.register(tool, handleTerminalSendInput)
        break
    }
  })
}
