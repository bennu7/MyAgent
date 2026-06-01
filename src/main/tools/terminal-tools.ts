import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'
import { terminalManager, maskSecrets } from '../terminal/terminal-manager'
import db from '../db'
import { randomUUID } from 'crypto'
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'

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
  },
  {
    name: 'terminal_read_session_history',
    description:
      'Membaca riwayat eksekusi perintah terminal untuk proyek saat ini dari database dan log lokal.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Filter berdasarkan ID sesi terminal.'
        },
        commandId: {
          type: 'string',
          description: 'Filter berdasarkan ID perintah tertentu.'
        },
        query: {
          type: 'string',
          description: 'Cari teks di dalam perintah yang dijalankan.'
        },
        tailLines: {
          type: 'number',
          description: 'Ambil N baris terakhir dari output log perintah.'
        },
        limit: {
          type: 'number',
          description: 'Membatasi jumlah baris riwayat perintah yang dikembalikan. Default: 20.'
        }
      }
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

  const projectId = context.projectId ? String(context.projectId) : ''
  const agentId = context.agentId ? String(context.agentId) : null
  const conversationId = context.conversationId ? String(context.conversationId) : null
  const toolCallId = context.toolCallId ? String(context.toolCallId) : null

  const timeoutMs = Number(args.timeout ?? 30000)
  const sessionIdArg = args.sessionId ? String(args.sessionId) : undefined

  try {
    const sessionId = resolveSession(sessionIdArg, projectRoot)

    // Resolve project ID if not provided in context
    let finalProjectId = projectId
    if (!finalProjectId) {
      const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
        | { id: string }
        | undefined
      if (project) {
        finalProjectId = project.id
      }
    }

    const session = terminalManager.getSession(sessionId)
    if (!session) {
      return { error: 'Sesi terminal tidak ditemukan' }
    }

    // 1. Generate commandId and initial record in DB
    const commandId = randomUUID()
    const startedAt = new Date().toISOString()

    if (finalProjectId) {
      db.prepare(
        `
        INSERT INTO terminal_commands (
          id, session_id, project_id, agent_id, conversation_id, tool_call_id, command, cwd, started_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      ).run(
        commandId,
        sessionId,
        finalProjectId,
        agentId,
        conversationId,
        toolCallId,
        command,
        session.cwd,
        startedAt
      )
    }

    // Wait for output sentinel matching
    return new Promise((resolvePromise) => {
      let outputBuffer = ''
      let resolved = false

      const cleanup = () => {
        resolved = true
      }

      // Save log file helper
      const saveLogFile = (cleanOutput: string) => {
        try {
          const logDir = join(projectRoot, '.workspace', 'logs', 'terminal', sessionId)
          if (!existsSync(logDir)) {
            mkdirSync(logDir, { recursive: true })
          }
          const logPath = join(logDir, `${commandId}.log`)
          writeFileSync(logPath, cleanOutput, 'utf-8')
          return logPath
        } catch (err) {
          console.error('Failed to save terminal log file:', err)
          return null
        }
      }

      // Update SQLite command entry helper
      const updateCommandDb = (
        exitCode: number | null,
        timedOut: boolean,
        cleanOutput: string,
        logPath: string | null
      ) => {
        if (!finalProjectId) return
        try {
          const outputTail = cleanOutput.split('\n').slice(-100).join('\n')
          db.prepare(
            `
            UPDATE terminal_commands
            SET exit_code = ?, timed_out = ?, output_tail = ?, log_path = ?, ended_at = ?
            WHERE id = ?
          `
          ).run(
            exitCode,
            timedOut ? 1 : 0,
            outputTail,
            logPath,
            new Date().toISOString(),
            commandId
          )
        } catch (err) {
          console.error('Failed to update SQLite terminal command:', err)
        }
      }

      // 1. Setup timeout
      const timeoutTimer = setTimeout(() => {
        if (resolved) return
        cleanup()

        const cleanOutput = maskSecrets(outputBuffer)
        const logPath = saveLogFile(cleanOutput)
        updateCommandDb(null, true, cleanOutput, logPath)

        resolvePromise({
          success: false,
          sessionId,
          commandId,
          command,
          exitCode: null,
          timedOut: true,
          output: cleanOutput,
          outputTruncated: true,
          startedAt,
          endedAt: new Date().toISOString()
        })
      }, timeoutMs)

      const initialBufferLength = session.buffer.length
      let lastCheckedIndex = initialBufferLength

      // We'll write the command followed by the exit code echo sentinel
      const sentinel = `__CMD_FINISHED_CODE_${Math.random().toString(36).slice(2)}__`

      // Send the command and command status echo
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
            const cleanOutput = maskSecrets(
              outputBuffer.replace(new RegExp(`\\r?\\n?${sentinel}_\\d+\\r?\\n?`), '').trim()
            )
            const logPath = saveLogFile(cleanOutput)
            updateCommandDb(exitCode, false, cleanOutput, logPath)

            resolvePromise({
              success: exitCode === 0,
              sessionId,
              commandId,
              command,
              exitCode,
              timedOut: false,
              output: cleanOutput,
              outputTruncated: false,
              startedAt,
              endedAt: new Date().toISOString()
            })
          }
        }

        // If session was killed
        if (session.status !== 'active') {
          clearTimeout(timeoutTimer)
          clearInterval(intervalTimer)
          cleanup()

          const cleanOutput = maskSecrets(outputBuffer)
          const logPath = saveLogFile(cleanOutput)
          updateCommandDb(null, false, cleanOutput, logPath)

          resolvePromise({
            success: false,
            sessionId,
            commandId,
            command,
            exitCode: null,
            timedOut: false,
            output: cleanOutput,
            outputTruncated: false,
            startedAt,
            endedAt: new Date().toISOString(),
            error: 'Sesi terminal keluar/mati selama eksekusi.'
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

/**
 * Tool Handler: terminal_read_session_history
 */
async function handleTerminalReadSessionHistory(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root tidak tersedia' }

  try {
    const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
      | { id: string }
      | undefined

    if (!project) return { error: `Project di path ${projectRoot} tidak ditemukan` }

    const sessionId = args.sessionId ? String(args.sessionId) : undefined
    const commandId = args.commandId ? String(args.commandId) : undefined
    const query = args.query ? String(args.query) : undefined
    const tailLines = args.tailLines ? Number(args.tailLines) : undefined
    const limit = Number(args.limit ?? 20)

    let sql = 'SELECT * FROM terminal_commands WHERE project_id = ?'
    const params: any[] = [project.id]

    if (sessionId) {
      sql += ' AND session_id = ?'
      params.push(sessionId)
    }
    if (commandId) {
      sql += ' AND id = ?'
      params.push(commandId)
    }
    if (query) {
      sql += ' AND command LIKE ?'
      params.push(`%${query}%`)
    }

    sql += ' ORDER BY started_at DESC LIMIT ?'
    params.push(limit)

    const commands = db.prepare(sql).all(...params) as any[]

    const results = commands.map((c) => {
      let output = c.output_tail || ''

      // If specific command requested and log_path exists, read full output (or tail of it)
      if (commandId && c.log_path && existsSync(c.log_path)) {
        try {
          const fullLog = readFileSync(c.log_path, 'utf-8')
          if (tailLines && tailLines > 0) {
            output = fullLog.split('\n').slice(-tailLines).join('\n')
          } else {
            output = fullLog
          }
        } catch (e) {
          console.warn('Failed to read terminal log file:', e)
        }
      } else if (tailLines && tailLines > 0 && output) {
        output = output.split('\n').slice(-tailLines).join('\n')
      }

      return {
        commandId: c.id,
        sessionId: c.session_id,
        command: c.command,
        cwd: c.cwd,
        exitCode: c.exit_code,
        timedOut: c.timed_out === 1,
        startedAt: c.started_at,
        endedAt: c.ended_at,
        output
      }
    })

    return {
      history: results,
      count: results.length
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
        toolRegistry.register(tool, handleTerminalExec)
        break
      case 'terminal_read_output':
        toolRegistry.register(tool, handleTerminalReadOutput)
        break
      case 'terminal_send_input':
        toolRegistry.register(tool, handleTerminalSendInput)
        break
      case 'terminal_read_session_history':
        toolRegistry.register(tool, handleTerminalReadSessionHistory)
        break
    }
  })
}
