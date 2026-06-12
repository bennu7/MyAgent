import { randomUUID } from 'crypto'
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import db from '../../db'
import { terminalManager, maskSecrets } from '../../terminal/terminal-manager'
import {
  decodeCommandEscapes,
  cleanTerminalOutputLines,
  cleanTerminalOutputText,
  getPromptInfo,
  MANUAL_INPUT_PROMPT_REGEX,
  INTERACTIVE_PROMPT_REGEX,
  SYSTEM_SHELL_PROMPT_REGEX
} from './terminal-output-parser'

/**
 * Helper to resolve, validate or spawn a terminal session.
 */
export function resolveSession(sessionId: string | undefined, projectRoot: string): string {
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
export async function handleTerminalExec(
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
export function handleTerminalListSessions(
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
export function handleTerminalReadOutput(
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
export function handleTerminalSendInput(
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
export async function handleTerminalReadSessionHistory(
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
