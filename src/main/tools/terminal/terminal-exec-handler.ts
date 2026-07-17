import { randomUUID } from 'crypto'
import { writeFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import db from '../../db'
import { terminalManager, maskSecrets } from '../../terminal/terminal-manager'
import {
  decodeCommandEscapes,
  cleanTerminalOutputText,
  getPromptInfo,
  MANUAL_INPUT_PROMPT_REGEX,
  INTERACTIVE_PROMPT_REGEX,
  SYSTEM_SHELL_PROMPT_REGEX,
  DB_CLI_PROMPT_REGEX,
  inferTerminalFailureFromOutput,
  looksLikeShellCommand,
  looksLikeSqlInput,
  getCommandLimits
} from './terminal-output-parser'
import { resolveSession } from './terminal-session-resolver'

/**
 * Tracks consecutive timeouts per session for circuit-breaking.
 * After CONSECUTIVE_TIMEOUT_THRESHOLD consecutive timeouts, the handler
 * attempts to recover by sending Ctrl+C to kill any stuck foreground process,
 * then falls back to non-sentinel (interactive) mode for subsequent commands.
 */
const CONSECUTIVE_TIMEOUT_THRESHOLD = 2
const sessionTimeoutCounters = new Map<string, number>()
const sessionForceInteractive = new Map<string, boolean>()

/**
 * Maximum bytes accumulated in the per-command output buffer before the tail is
 * kept and older content is discarded. Prevents unbounded memory growth for
 * long-running commands that produce massive output (e.g. verbose installs).
 * The limit is generous enough that normal commands never hit it, while the
 * tail preserves the most recent — and usually most relevant — output,
 * including the completion sentinel printed at the end of every command.
 */
const MAX_OUTPUT_BUFFER_BYTES = 5 * 1024 * 1024 // 5 MB

/**
 * Appends a chunk to the output buffer, trimming the head when the result would
 * exceed the configured cap. Sentinel markers are emitted at the end of a
 * command, so keeping the tail guarantees completion detection still works even
 * after a cap event.
 */
function appendOutputChunk(buffer: string, chunk: string): string {
  const next = buffer + chunk
  if (next.length > MAX_OUTPUT_BUFFER_BYTES) {
    return next.slice(next.length - MAX_OUTPUT_BUFFER_BYTES)
  }
  return next
}

/**
 * Tool Handler: terminal_exec
 *
 * Runs a command on PTY and waits for exit code or sentinel callback.
 * Handles timeouts, interactive shells, and manual prompt detection.
 * Updates the DB with the command status and saves full log files locally.
 *
 * @param args Tool arguments including command, timeout, and sessionId.
 * @param context Context containing projectRoot, projectId, etc.
 * @returns Result of command execution or error details.
 */
export async function handleTerminalExec(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const rawCommand = String(args.command ?? '').trim()
  if (!rawCommand) return { error: 'Parameter "command" is required' }
  const decodedCommand = decodeCommandEscapes(rawCommand)

  // Detect control characters (Ctrl+C / Ctrl+D) at start of command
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
  const conversationId = context.sessionId ? String(context.sessionId) : null
  const toolCallId = context.toolCallId ? String(context.toolCallId) : null

  const userTimeoutMs = args.timeout ? Number(args.timeout) : undefined
  const sessionIdArg = args.sessionId ? String(args.sessionId) : undefined
  const boundTerminalSessionId = context.boundTerminalSessionId
    ? String(context.boundTerminalSessionId)
    : undefined

  try {
    const sessionId = resolveSession({
      sessionId: sessionIdArg,
      projectRoot,
      boundTerminalSessionId
    })

    const limits = getCommandLimits(decodedCommand, userTimeoutMs)
    const timeoutMs = limits.timeoutMs
    const idleTimeoutMs = limits.idleTimeoutMs

    // Resolve project ID if not provided in context
    let finalProjectId = projectId
    if (!finalProjectId) {
      const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
        { id: string } | undefined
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

    // Smart guard: terminal is inside an interactive database CLI (mysql/psql/sqlite)
    // but the requested command looks like an OS shell command, not SQL. Sending it
    // raw would inject the shell command into the DB CLI and fail. Block early and
    // steer the agent toward filesystem tools or exiting the CLI first.
    if (
      command &&
      DB_CLI_PROMPT_REGEX.test(currentPromptInfo.currentPrompt) &&
      looksLikeShellCommand(command) &&
      !looksLikeSqlInput(command)
    ) {
      return {
        error: `Terminal is currently inside an interactive database CLI (prompt: "${currentPromptInfo.currentPrompt}"). The command "${command}" looks like an OS shell command, not a SQL statement or meta-command, so running it here would be typed into the database CLI and fail. For reading files, listing directories, or searching code, use the readFile, listFiles, and searchCode tools — they operate on the filesystem directly and are completely independent of the terminal state. If you genuinely need a system shell, first exit the database CLI (send "\\q" for mysql/psql or ".quit" for sqlite) via terminal_exec, confirm the prompt has returned to the system shell (ending in $ or %), then run your command.`,
        terminalState: 'interactive_db_cli',
        currentPrompt: currentPromptInfo.currentPrompt,
        isInteractivePrompt: currentPromptInfo.isInteractivePrompt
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

      const triggerTimeout = () => {
        if (resolved) return
        cleanup()

        // Circuit breaker: track consecutive timeouts
        const count = (sessionTimeoutCounters.get(sessionId) || 0) + 1
        sessionTimeoutCounters.set(sessionId, count)
        if (count >= CONSECUTIVE_TIMEOUT_THRESHOLD) {
          sessionForceInteractive.set(sessionId, true)
          console.warn(
            `[Terminal Exec] Session ${sessionId} reached ${count} consecutive timeouts. Force-recovery: sending Ctrl+C, switching to interactive mode.`
          )
          try {
            terminalManager.write(sessionId, '\x03')
          } catch {
            /* ignore */
          }
        }

        const promptInfo = getPromptInfo(session.buffer)
        const cleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
        const logPath = saveLogFile(cleanOutput)
        const waitingForManualInput = MANUAL_INPUT_PROMPT_REGEX.test(promptInfo.currentPrompt)
        updateCommandDb(null, !waitingForManualInput, cleanOutput, logPath)

        resolvePromise({
          success: false,
          sessionId,
          commandId,
          command: decodedCommand,
          exitCode: null,
          timedOut: !waitingForManualInput,
          output: waitingForManualInput
            ? `${cleanOutput}\n\n[System Info: Terminal is waiting for manual user input/confirmation. The agent must not emit pseudo tool-call markup; use terminal_send_input only as a real tool call if it is available and approved.]`.trim()
            : cleanOutput,
          outputTruncated: !waitingForManualInput,
          startedAt,
          endedAt: new Date().toISOString(),
          ...(waitingForManualInput
            ? { waitingForManualInput: true, error: 'Terminal is waiting for manual input.' }
            : {}),
          ...promptInfo
        })
      }

      // 1. Setup timeout
      const timeoutTimer = setTimeout(triggerTimeout, timeoutMs)

      const initialChunks = session.totalChunksPushed || 0
      let lastCheckedIndex = initialChunks

      let isInteractive = false
      let sentinel = ''
      let executionStarted = false

      const runCommandPayload = () => {
        executionStarted = true
        const currentCleanHistory = cleanTerminalOutputText(maskSecrets(session.buffer.join('')))
        const historyLines = currentCleanHistory
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
        const lastHistoryLine = historyLines[historyLines.length - 1] || ''
        isInteractive = INTERACTIVE_PROMPT_REGEX.test(lastHistoryLine)

        if (!command) {
          // If the main command is empty (e.g. only control input \x03), complete quickly after PTY processes the input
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
          /^\s*\(?\s*(?:python3?|node|irb|pry|php\s+-a|R(?:\s+--no-save)?|bun\s+repl)\b/i.test(
            command.trim()
          ) ||
          timeoutMs <= 2000

        const forceInteractive = sessionForceInteractive.get(sessionId) === true

        let fullCommand = ''
        if (isInteractive || isManualInteractiveCommand || forceInteractive) {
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

      let lastOutputTime = Date.now()

      const intervalTimer = setInterval(() => {
        if (resolved) {
          clearInterval(intervalTimer)
          return
        }

        if (!executionStarted) return

        // Check rolling idle timeout
        if (Date.now() - lastOutputTime > idleTimeoutMs) {
          console.warn(
            `[Terminal Exec] Idle timeout of ${idleTimeoutMs}ms reached for command. Triggering early timeout.`
          )
          clearTimeout(timeoutTimer)
          clearInterval(intervalTimer)
          triggerTimeout()
          return
        }

        // Read new data in buffer
        const currentChunks = session.totalChunksPushed || 0
        if (currentChunks > lastCheckedIndex) {
          const diff = currentChunks - lastCheckedIndex
          const newData = session.buffer.slice(-diff).join('')
          outputBuffer = appendOutputChunk(outputBuffer, newData)
          lastCheckedIndex = currentChunks
          lastOutputTime = Date.now()

          if (!executionStarted) return

          // Check manual input prompt first to return control immediately without delay/timeout
          const currentCleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
          const currentLines = currentCleanOutput
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean)
          const lastLineText = currentLines[currentLines.length - 1] || ''
          const promptInfoFromBuffer = getPromptInfo(session.buffer)

          if (
            MANUAL_INPUT_PROMPT_REGEX.test(lastLineText) ||
            MANUAL_INPUT_PROMPT_REGEX.test(promptInfoFromBuffer.currentPrompt)
          ) {
            clearTimeout(timeoutTimer)
            clearInterval(intervalTimer)
            cleanup()

            // Reset timeout counter on success
            sessionTimeoutCounters.set(sessionId, 0)

            const logPath = saveLogFile(currentCleanOutput)
            updateCommandDb(0, false, currentCleanOutput, logPath)

            resolvePromise({
              success: false,
              sessionId,
              commandId,
              command: decodedCommand,
              exitCode: null,
              timedOut: false,
              output: `${currentCleanOutput}\n\n[System Info: Terminal is waiting for manual user input/password. Control has been successfully returned to the user.]`,
              outputTruncated: false,
              startedAt,
              endedAt: new Date().toISOString(),
              waitingForManualInput: true,
              error: 'Terminal is waiting for manual input.',
              ...promptInfoFromBuffer
            })
            return
          }

          // Check if prompt becomes interactive (e.g. mysql> or >>>) to return control immediately
          if (INTERACTIVE_PROMPT_REGEX.test(lastLineText)) {
            clearTimeout(timeoutTimer)
            clearInterval(intervalTimer)
            cleanup()

            // Reset timeout counter on success
            sessionTimeoutCounters.set(sessionId, 0)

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
            const lines = cleanOutput
              .split('\n')
              .map((l) => l.trim())
              .filter(Boolean)
            const lastLine = lines[lines.length - 1] || ''

            if (
              (INTERACTIVE_PROMPT_REGEX.test(lastLine.trim()) ||
                SYSTEM_SHELL_PROMPT_REGEX.test(lastLine.trim())) &&
              outputBuffer.length > command.length
            ) {
              clearTimeout(timeoutTimer)
              clearInterval(intervalTimer)
              cleanup()

              // Reset timeout counter on success
              sessionTimeoutCounters.set(sessionId, 0)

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

              // Reset timeout counter on success
              sessionTimeoutCounters.set(sessionId, 0)

              const exitCode = parseInt(match[1], 10)
              const cleanOutput = cleanTerminalOutputText(
                maskSecrets(
                  outputBuffer.replace(new RegExp(`\\r?\\n?${sentinel}_\\d+\\r?\\n?`), '').trim()
                )
              )
              const logPath = saveLogFile(cleanOutput)
              const inferredFailure =
                exitCode === 0 ? inferTerminalFailureFromOutput(cleanOutput) : null
              const effectiveExitCode = inferredFailure ? 1 : exitCode
              updateCommandDb(effectiveExitCode, false, cleanOutput, logPath)

              const promptInfo = getPromptInfo(session.buffer)
              resolvePromise({
                success: effectiveExitCode === 0,
                sessionId,
                commandId,
                command: decodedCommand,
                exitCode: effectiveExitCode,
                timedOut: false,
                output: cleanOutput,
                outputTruncated: false,
                startedAt,
                endedAt: new Date().toISOString(),
                ...(inferredFailure || {}),
                ...promptInfo
              })
            } else {
              // Fallback: if the sentinel was lost/corrupted but the shell prompt has returned,
              // and a grace period (2000ms) has passed since command started.
              const elapsed = Date.now() - new Date(startedAt).getTime()
              const PROMPT_FALLBACK_DELAY_MS = 2000
              if (elapsed > PROMPT_FALLBACK_DELAY_MS) {
                const cleanOutput = cleanTerminalOutputText(maskSecrets(outputBuffer))
                const lines = cleanOutput
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)
                const lastLine = lines[lines.length - 1] || ''

                if (
                  SYSTEM_SHELL_PROMPT_REGEX.test(lastLine) &&
                  outputBuffer.length > command.length + 10
                ) {
                  console.warn(
                    `[Terminal Exec] Sentinel not found but shell prompt detected. Falling back.`
                  )
                  clearTimeout(timeoutTimer)
                  clearInterval(intervalTimer)
                  cleanup()

                  // Reset timeout counter on success
                  sessionTimeoutCounters.set(sessionId, 0)

                  const partialMatch = outputBuffer.match(
                    /__CMD_FINISHED_CODE_[a-z0-9]+__(?:_(\d+))?/
                  )
                  const parsedExitCode = partialMatch?.[1] ? parseInt(partialMatch[1], 10) : 0
                  const inferredFailure =
                    parsedExitCode === 0 ? inferTerminalFailureFromOutput(cleanOutput) : null
                  const exitCode = inferredFailure ? 1 : parsedExitCode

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
                    ...(inferredFailure || {}),
                    ...promptInfo
                  })
                }
              }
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
      }, 50)
    })
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}
