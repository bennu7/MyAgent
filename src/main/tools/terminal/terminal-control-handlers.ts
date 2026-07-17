import { readFileSync, existsSync } from 'fs'
import db from '../../db'
import { terminalManager } from '../../terminal/terminal-manager'
import {
  cleanTerminalOutputLines,
  getPromptInfo,
  decodeCommandEscapes
} from './terminal-output-parser'
import { resolveSession } from './terminal-session-resolver'

/**
 * Tool Handler: terminal_list_sessions
 *
 * Retrieves all active terminal sessions for the current project,
 * including titles, CWDs, shell info, and a brief snippet of recent output.
 *
 * @param _args Unused tool arguments.
 * @param context Context containing projectRoot, projectId, etc.
 * @returns List of active sessions.
 */
export function handleTerminalListSessions(
  _args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
      { id: string } | undefined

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
 *
 * Reads recent buffer history lines from the target session.
 *
 * @param args Tool arguments including lines count and sessionId.
 * @param context Context containing projectRoot, projectId, etc.
 * @returns Object with lines array and count.
 */
export function handleTerminalReadOutput(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Record<string, unknown> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  const lines = Number(args.lines ?? 100)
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
 *
 * Writes raw characters/keypresses directly to PTY stdin.
 *
 * @param args Tool arguments including raw input string and sessionId.
 * @param context Context containing projectRoot, projectId, etc.
 * @returns Object indicating success.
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
  const boundTerminalSessionId = context.boundTerminalSessionId
    ? String(context.boundTerminalSessionId)
    : undefined

  try {
    const sessionId = resolveSession({
      sessionId: sessionIdArg,
      projectRoot,
      boundTerminalSessionId
    })
    const decodedInput = decodeCommandEscapes(input)
    terminalManager.write(sessionId, decodedInput)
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
 *
 * Fetches command execution records from SQLite and retrieves
 * the full logged output if saved.
 *
 * @param args Tool filters including sessionId, commandId, search query, limit, etc.
 * @param context Context containing projectRoot, projectId, etc.
 * @returns History results array.
 */
export async function handleTerminalReadSessionHistory(
  args: Record<string, unknown>,
  context: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const projectRoot = String(context.projectRoot ?? '')
  if (!projectRoot) return { error: 'Project root is not available' }

  try {
    const project = db.prepare('SELECT id FROM projects WHERE path = ?').get(projectRoot) as
      { id: string } | undefined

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
