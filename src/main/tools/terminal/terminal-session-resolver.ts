import db from '../../db'
import { terminalManager } from '../../terminal/terminal-manager'
import { pickTerminalSessionId } from './terminal-session-policy'

export type { PickTerminalSessionResult } from './terminal-session-policy'
export { pickTerminalSessionId } from './terminal-session-policy'

export interface ResolveSessionInput {
  /** Explicit session id from the tool call args (highest priority when valid). */
  sessionId?: string
  /** Absolute project root path used to resolve project id and spawn cwd. */
  projectRoot: string
  /**
   * Chat-session bound terminal id from Phase 13 session binding.
   * Used when the model does not pass sessionId.
   */
  boundTerminalSessionId?: string
  /**
   * When true, never auto-spawn a new PTY. Fail with a clear error if no
   * active session matches the requested or bound id (or a single active session).
   */
  requireExisting?: boolean
}

/**
 * Resolves, validates, or spawns an active terminal session for a project.
 *
 * Priority when no valid session is selected:
 * 1. Tool-args `sessionId` (if still active)
 * 2. Chat-session `boundTerminalSessionId` (if still active)
 * 3. The only active session for the project
 * 4. First active session (legacy fallback; UI binding should avoid multi-tab ambiguity)
 * 5. Spawn a new "Agent Terminal" unless `requireExisting` is true
 */
export function resolveSession(
  input: ResolveSessionInput | string | undefined,
  projectRoot?: string
): string {
  // Backward-compatible call shape: resolveSession(sessionId, projectRoot)
  const normalized: ResolveSessionInput =
    typeof input === 'object' && input !== null && 'projectRoot' in input
      ? input
      : { sessionId: input as string | undefined, projectRoot: String(projectRoot ?? '') }

  const {
    sessionId: requestedId,
    projectRoot: root,
    boundTerminalSessionId,
    requireExisting = false
  } = normalized

  if (!root) {
    throw new Error('Project root is not available')
  }

  const project = db.prepare('SELECT id, name FROM projects WHERE path = ?').get(root) as
    { id: string; name: string } | undefined

  if (!project) {
    throw new Error(`Project at path ${root} not found`)
  }

  const activeSessions = terminalManager.list(project.id).filter((s) => s.status === 'active')
  const activeIds = activeSessions.map((s) => s.id)

  // Drop cross-project or stale bound ids (must belong to this project's active PTYs).
  const safeBoundId =
    boundTerminalSessionId && activeIds.includes(boundTerminalSessionId)
      ? boundTerminalSessionId
      : undefined
  if (boundTerminalSessionId && !safeBoundId) {
    console.warn(
      `[terminal-session-resolver] Ignoring bound terminal ${boundTerminalSessionId} ` +
        `(not an active session for project ${project.id}).`
    )
  }

  const pick = pickTerminalSessionId({
    requestedId,
    boundId: safeBoundId,
    activeIds
  })

  if (pick.sessionId) {
    // Defense in depth: never return a session that is not in this project's active set.
    if (!activeIds.includes(pick.sessionId)) {
      throw new Error(
        `Terminal session ${pick.sessionId} is not active for project ${project.name}`
      )
    }
    if (pick.reason === 'first_active' && activeIds.length > 1) {
      console.warn(
        `[terminal-session-resolver] Multiple active terminals (${activeIds.length}); ` +
          `using first active "${pick.sessionId}". Bind a terminal on the chat session to avoid ambiguity.`
      )
    }
    return pick.sessionId
  }

  if (requireExisting) {
    if (requestedId) {
      throw new Error(
        `Active terminal session with ID ${requestedId} not found for this project. Select a bound terminal in the chat bar.`
      )
    }
    if (boundTerminalSessionId) {
      throw new Error(
        `Bound terminal session is no longer active. Re-select a terminal in the chat bar.`
      )
    }
    throw new Error(
      'No active terminal session. Open a terminal in the right dock and bind it to this chat before running shell commands.'
    )
  }

  if (requestedId && !activeIds.includes(requestedId)) {
    throw new Error(`Active terminal session with ID ${requestedId} not found for this project`)
  }

  if (boundTerminalSessionId && !activeIds.includes(boundTerminalSessionId)) {
    console.warn(
      `[terminal-session-resolver] Bound terminal ${boundTerminalSessionId} is inactive; spawning a new agent terminal.`
    )
  }

  const session = terminalManager.spawn({
    projectId: project.id,
    cwd: root,
    title: `Agent Terminal (${project.name})`
  })

  return session.id
}
