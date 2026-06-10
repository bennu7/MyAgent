import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'
import { terminalManager, maskSecrets } from '../terminal/terminal-manager'
import db from '../db'
import { randomUUID } from 'crypto'
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'

const ANSI_ESCAPE_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g
const ZSH_AUTOCOMPLETE_NOISE = /^(?:\(%?\)|%|>\s*$|\(\)\s*$|cmdand\s+cmdand\s+cmdand)/
const INTERACTIVE_PROMPT_REGEX =
  /(?:mysql|mariadb)(?:\s+\[[^\]]+\])?>\s*$|(?:mysql|mariadb)\s+->\s*$|[\w.-]+(?:=>|=\#)\s*$|sqlite\d*>\s*$|>>>\s*$|^\s*>\s*$/i
const SYSTEM_SHELL_PROMPT_REGEX = /[%$#❯➜→▶]\s*$|[\w.-]+(?:>\s*$)|^\s*>\s*$/iu
const MANUAL_INPUT_PROMPT_REGEX =
  /password(?:\s+for\s+[\w.-]+)?:\s*$|passphrase:\s*$|[?\[\((](?:y\/n|yes\/no)[\)\]?]\s*$/i

function decodeCommandEscapes(cmd: string): string {
  return cmd
    .replace(/\\r/g, '\r')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\+u0003|\\+x03/gi, '\x03') // Ctrl+C tangguh terhadap multi-backslash
    .replace(/\\+u0004|\\+x04/gi, '\x04') // Ctrl+D tangguh terhadap multi-backslash
    .replace(/\\+u000d/g, '\r')
}

function cleanTerminalOutputLines(lines: string[]): string[] {
  return lines
    .map((line) => line.replace(ANSI_ESCAPE_PATTERN, '').replace(/\r$/, '').trimEnd())
    .filter((line) => {
      const trimmed = line.trim()
      if (!trimmed) return false
      if (ZSH_AUTOCOMPLETE_NOISE.test(trimmed)) return false
      if (/^[\s%()]+\(\)\s*$/.test(trimmed)) return false
      if (trimmed.includes('__CMD_FINISHED_CODE_')) return false
      return true
    })
    .map((line) => line.replace(/__CMD_FINISHED_CODE_[a-z0-9]+__(_\d+)?/gi, '').trimEnd())
}

function cleanTerminalOutputText(text: string): string {
  return cleanTerminalOutputLines(text.split('\n')).join('\n')
}

function getPromptInfo(buffer: string[]): {
  currentPrompt: string
  isInteractivePrompt: boolean
} {
  const currentCleanHistory = cleanTerminalOutputText(maskSecrets(buffer.join('')))
  const historyLines = currentCleanHistory.split('\n')
  const lastHistoryLine = (historyLines[historyLines.length - 1] || '').trim()
  return {
    currentPrompt: lastHistoryLine,
    isInteractivePrompt:
      INTERACTIVE_PROMPT_REGEX.test(lastHistoryLine) ||
      MANUAL_INPUT_PROMPT_REGEX.test(lastHistoryLine)
  }
}

const TERMINAL_TOOLS: ToolDefinition[] = [
  {
    name: 'terminal_list_sessions',
    description:
      'Retrieve a list of all active terminal sessions for the current project, including their titles and output snippets.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'terminal_exec',
    description:
      'Execute a command or query inside the active project terminal (e.g. shell commands or SQL/backslash commands if currently inside a database CLI like psql). It automatically appends Enter and waits for the command to finish.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description:
            'The command or SQL query to execute (e.g. "ls -la" or "SELECT * FROM users;").'
        },
        timeout: {
          type: 'number',
          description:
            'Execution timeout limit in milliseconds. Default: 30000 (30 seconds). Set to 1000-2000 ms if starting an interactive command that requires immediate manual user input (like typing a password, e.g. "mysql -u root -p" or "sudo") so the tool returns control to the user immediately.'
        },
        sessionId: {
          type: 'string',
          description:
            'ID of the active terminal session to execute the command. If empty, the first active terminal will be used.'
        }
      },
      required: ['command']
    }
  },
  {
    name: 'terminal_read_output',
    description: 'Read the latest output lines from the active terminal session.',
    parameters: {
      type: 'object',
      properties: {
        lines: {
          type: 'number',
          description: 'Number of recent output lines to read. Default: 100.'
        },
        sessionId: {
          type: 'string',
          description:
            'ID of the active terminal session to read the output from. If empty, the first active terminal will be used.'
        }
      }
    }
  },
  {
    name: 'terminal_send_input',
    description:
      'Send raw keypresses or control characters to the running terminal stdin (e.g. writing "y" for confirmations, or "\\u0003" for Ctrl+C). Do NOT use this to execute standard commands or SQL queries; use terminal_exec instead, as terminal_send_input does not automatically submit/append newlines.',
    parameters: {
      type: 'object',
      properties: {
        input: {
          type: 'string',
          description: 'Raw character input (e.g. "y", "\\u0003", "\\u0004").'
        },
        sessionId: {
          type: 'string',
          description:
            'ID of the active terminal session to send input to. If empty, the first active terminal will be used.'
        }
      },
      required: ['input']
    }
  },
  {
    name: 'terminal_read_session_history',
    description:
      'Read terminal command execution history for the current project from the database and local logs.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Filter by terminal session ID.'
        },
        commandId: {
          type: 'string',
          description: 'Filter by a specific command ID.'
        },
        query: {
          type: 'string',
          description: 'Search text within executed commands.'
        },
        tailLines: {
          type: 'number',
          description: 'Retrieve the last N lines of the command log output.'
        },
        limit: {
          type: 'number',
          description: 'Limit the number of command history rows returned. Default: 20.'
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
    throw new Error(`Project at path ${projectRoot} not found`)
  }

  const activeSessions = terminalManager.list(project.id).filter((s) => s.status === 'active')

  if (sessionId) {
    const found = activeSessions.find((s) => s.id === sessionId)
    if (!found) {
      throw new Error(`Active terminal session with ID ${sessionId} not found for this project`)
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
  const rawCommand = String(args.command ?? '').trim()
  if (!rawCommand) return { error: 'Parameter "command" is required' }
  const decodedCommand = decodeCommandEscapes(rawCommand)

  // Deteksi karakter kontrol (Ctrl+C / Ctrl+D) di awal perintah
  const controlPattern = /^(?:[\x03\x04]|\\+u0003|\\+x03|\\+u0004|\\+x04)+/i
  const controlMatch = decodedCommand.match(controlPattern)
  const controlPrefix = controlMatch
    ? controlMatch[0].replace(/\\+u0003|\\+x03/gi, '\x03').replace(/\\+u0004|\\+x04/gi, '\x04')
    : ''
  const command = controlMatch ? decodedCommand.slice(controlMatch[0].length) : decodedCommand

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available in context' }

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
      return { error: 'Terminal session not found' }
    }

    const currentPromptInfo = getPromptInfo(session.buffer)
    if (MANUAL_INPUT_PROMPT_REGEX.test(currentPromptInfo.currentPrompt)) {
      return {
        error: `Terminal is currently waiting for manual user input (Prompt: "${currentPromptInfo.currentPrompt}"). Do NOT use terminal_exec to send inputs to password/manual prompts, as terminal_exec wraps commands in subshells. Instead, let the user type it manually, or use terminal_send_input to send raw characters if automation is required.`
      }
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
        decodedCommand,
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

        const cleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
        const logPath = saveLogFile(cleanOutput)
        updateCommandDb(null, true, cleanOutput, logPath)

        const promptInfo = getPromptInfo(session.buffer)
        resolvePromise({
          success: false,
          sessionId,
          commandId,
          command: decodedCommand,
          exitCode: null,
          timedOut: true,
          output: cleanOutput,
          outputTruncated: true,
          startedAt,
          endedAt: new Date().toISOString(),
          ...promptInfo
        })
      }, timeoutMs)

      const initialBufferLength = session.buffer.length
      let lastCheckedIndex = initialBufferLength

      let isInteractive = false
      let sentinel = ''
      let executionStarted = false

      const runCommandPayload = () => {
        executionStarted = true
        const currentCleanHistory = cleanTerminalOutputText(maskSecrets(session.buffer.join('')))
        const historyLines = currentCleanHistory.split('\n')
        const lastHistoryLine = historyLines[historyLines.length - 1] || ''
        isInteractive = INTERACTIVE_PROMPT_REGEX.test(lastHistoryLine.trim())

        if (!command) {
          // Jika command utama kosong (misalnya hanya kirim \x03), selesaikan dengan cepat setelah PTY memproses input kontrol
          setTimeout(() => {
            if (resolved) return
            cleanup()
            clearTimeout(timeoutTimer)
            clearInterval(intervalTimer)

            const cleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
            const logPath = saveLogFile(cleanOutput)
            updateCommandDb(0, false, cleanOutput, logPath)

            const promptInfo = getPromptInfo(session.buffer)
            resolvePromise({
              success: true,
              sessionId,
              commandId,
              command: decodedCommand,
              exitCode: 0,
              timedOut: false,
              output: cleanOutput,
              outputTruncated: false,
              startedAt,
              endedAt: new Date().toISOString(),
              ...promptInfo
            })
          }, 200)
          return
        }

        const isManualInteractiveCommand =
          /mysql\s+.*-p\b|psql\s+.*-W\b|sudo\s+|ssh\s+/i.test(command) ||
          (/^\s*\(?\s*(?:mysql|psql|mariadb|sqlite\d*|postgres)\b/i.test(command.trim()) &&
            !/[<-]|-(?:e|f|c)\b/.test(command)) ||
          timeoutMs <= 2000

        let fullCommand = ''
        if (isInteractive || isManualInteractiveCommand) {
          fullCommand = `${command}\r`
        } else {
          sentinel = `__CMD_FINISHED_CODE_${Math.random().toString(36).slice(2)}__`
          fullCommand = `(${command}); echo ""; echo "${sentinel}_$?"\r`
        }

        terminalManager.write(sessionId, fullCommand)
      }

      if (controlPrefix) {
        terminalManager.write(sessionId, controlPrefix)
        setTimeout(() => {
          if (!resolved) {
            runCommandPayload()
          }
        }, 150)
      } else {
        runCommandPayload()
      }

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

          if (!executionStarted) return

          // Cek manual input prompt terlebih dahulu agar langsung mengembalikan kontrol tanpa delay/timeout
          const currentCleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
          const currentLines = currentCleanOutput.split('\n')
          const lastLineText = (currentLines[currentLines.length - 1] || '').trim()

          if (MANUAL_INPUT_PROMPT_REGEX.test(lastLineText)) {
            clearTimeout(timeoutTimer)
            clearInterval(intervalTimer)
            cleanup()

            const logPath = saveLogFile(currentCleanOutput)
            updateCommandDb(0, false, currentCleanOutput, logPath)

            const promptInfo = getPromptInfo(session.buffer)
            resolvePromise({
              success: true,
              sessionId,
              commandId,
              command: decodedCommand,
              exitCode: 0,
              timedOut: false,
              output: `${currentCleanOutput}\n\n[System Info: Terminal is waiting for manual user input/password. Control has been successfully returned to the user.]`,
              outputTruncated: false,
              startedAt,
              endedAt: new Date().toISOString(),
              waitingForManualInput: true,
              ...promptInfo
            })
            return
          }

          // Cek jika prompt menjadi interaktif (seperti mysql> atau >>>) agar segera mengembalikan kontrol
          if (INTERACTIVE_PROMPT_REGEX.test(lastLineText)) {
            clearTimeout(timeoutTimer)
            clearInterval(intervalTimer)
            cleanup()

            const logPath = saveLogFile(currentCleanOutput)
            updateCommandDb(0, false, currentCleanOutput, logPath)

            const promptInfo = getPromptInfo(session.buffer)
            resolvePromise({
              success: true,
              sessionId,
              commandId,
              command: decodedCommand,
              exitCode: 0,
              timedOut: false,
              output: currentCleanOutput,
              outputTruncated: false,
              startedAt,
              endedAt: new Date().toISOString(),
              ...promptInfo
            })
            return
          }

          if (isInteractive || !sentinel) {
            const cleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
            const lines = cleanOutput.split('\n')
            const lastLine = lines[lines.length - 1] || ''

            if (
              (INTERACTIVE_PROMPT_REGEX.test(lastLine.trim()) ||
                SYSTEM_SHELL_PROMPT_REGEX.test(lastLine.trim())) &&
              outputBuffer.length > command.length
            ) {
              clearTimeout(timeoutTimer)
              clearInterval(intervalTimer)
              cleanup()

              const logPath = saveLogFile(cleanOutput)
              updateCommandDb(0, false, cleanOutput, logPath)

              const promptInfo = getPromptInfo(session.buffer)
              resolvePromise({
                success: true,
                sessionId,
                commandId,
                command: decodedCommand,
                exitCode: 0,
                timedOut: false,
                output: cleanOutput,
                outputTruncated: false,
                startedAt,
                endedAt: new Date().toISOString(),
                ...promptInfo
              })
            }
          } else {
            // Check if sentinel is in output
            const match = outputBuffer.match(new RegExp(`${sentinel}_(\\d+)`))
            if (match) {
              clearTimeout(timeoutTimer)
              clearInterval(intervalTimer)
              cleanup()

              const exitCode = parseInt(match[1], 10)
              const cleanOutput = cleanTerminalOutputText(
                maskSecrets(
                  outputBuffer.replace(new RegExp(`\\r?\\n?${sentinel}_\\d+\\r?\\n?`), '').trim()
                )
              )
              const logPath = saveLogFile(cleanOutput)
              updateCommandDb(exitCode, false, cleanOutput, logPath)

              const promptInfo = getPromptInfo(session.buffer)
              resolvePromise({
                success: exitCode === 0,
                sessionId,
                commandId,
                command: decodedCommand,
                exitCode,
                timedOut: false,
                output: cleanOutput,
                outputTruncated: false,
                startedAt,
                endedAt: new Date().toISOString(),
                ...promptInfo
              })
            }
          }
        }

        // If session was killed
        if (session.status !== 'active') {
          clearTimeout(timeoutTimer)
          clearInterval(intervalTimer)
          cleanup()

          const cleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
          const logPath = saveLogFile(cleanOutput)
          updateCommandDb(null, false, cleanOutput, logPath)

          const promptInfo = getPromptInfo(session.buffer)
          resolvePromise({
            success: false,
            sessionId,
            commandId,
            command: decodedCommand,
            exitCode: null,
            timedOut: false,
            output: cleanOutput,
            outputTruncated: false,
            startedAt,
            endedAt: new Date().toISOString(),
            error: 'Terminal session exited/died during execution.',
            ...promptInfo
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
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
      | { id: string }
      | undefined

    if (!project) return { error: `Project at path ${projectRoot} not found` }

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
  if (!projectRoot) return { error: 'Project root is not available' }

  const lines = Number(args.lines ?? 100)
  const sessionIdArg = args.sessionId ? String(args.sessionId) : undefined

  try {
    const sessionId = resolveSession(sessionIdArg, projectRoot)
    const rawLines = terminalManager.readOutput(sessionId, lines)
    const outputLines = cleanTerminalOutputLines(rawLines)
    const session = terminalManager.getSession(sessionId)
    const promptInfo = session
      ? getPromptInfo(session.buffer)
      : { currentPrompt: '', isInteractivePrompt: false }
    return {
      sessionId,
      lines: outputLines,
      count: outputLines.length,
      ...promptInfo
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
  if (!input) return { error: 'Parameter "input" is required' }

  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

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
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
      | { id: string }
      | undefined

    if (!project) return { error: `Project at path ${projectRoot} not found` }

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
