import db from '../../db'
import { terminalManager } from '../../terminal/terminal-manager'

/**
 * Resolves, validates, or spawns an active terminal session for a project.
 *
 * If a sessionId is provided, it validates that it exists and is active for the project.
 * If no sessionId is provided, it returns the first active session found, or spawns a new one
 * if none exist.
 *
 * @param sessionId Optional ID of an existing terminal session.
 * @param projectRoot The absolute path to the project root directory.
 * @returns The resolved terminal session ID.
 * @throws Error if the project is not found in the database or if the requested session is invalid.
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
