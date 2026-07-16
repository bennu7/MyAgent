import { randomUUID } from 'crypto'
import type Database from 'better-sqlite3'

const MIGRATION_NAME = '011_legacy_chat_migration'

/**
 * Migrates legacy conversations without session_id into default chat sessions.
 */
export function runLegacyChatMigration(db: Database.Database): void {
  const executedLegacy = db.prepare('SELECT id FROM _migrations WHERE name = ?').get(MIGRATION_NAME)
  if (executedLegacy) {
    return
  }

  console.log(`Running programmatic migration: ${MIGRATION_NAME}`)
  try {
    db.transaction(() => {
      const orphanMessages = db
        .prepare('SELECT id, project_id, agent_id FROM conversations WHERE session_id IS NULL')
        .all() as Array<{
        id: string
        project_id: string
        agent_id: string
      }>

      if (orphanMessages.length > 0) {
        const groups = new Map<string, Array<{ id: string }>>()
        for (const msg of orphanMessages) {
          const key = `${msg.project_id}::${msg.agent_id}`
          if (!groups.has(key)) {
            groups.set(key, [])
          }
          groups.get(key)!.push(msg)
        }

        const agents = db.prepare('SELECT id, name FROM agents').all() as Array<{
          id: string
          name: string
        }>
        const agentNameMap = new Map(agents.map((a) => [a.id, a.name]))

        const insertSession = db.prepare(`
            INSERT OR IGNORE INTO chat_sessions (id, project_id, title, is_archived)
            VALUES (?, ?, ?, 0)
          `)
        const updateMessage = db.prepare(`
            UPDATE conversations SET session_id = ? WHERE id = ?
          `)

        for (const [key, msgs] of groups.entries()) {
          const [projectId, agentId] = key.split('::')
          const agentName = agentNameMap.get(agentId) || agentId
          const sessionId = randomUUID()
          const sessionTitle = `Obrolan Default (${agentName})`

          insertSession.run(sessionId, projectId, sessionTitle)

          for (const msg of msgs) {
            updateMessage.run(sessionId, msg.id)
          }
        }
      }

      db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(MIGRATION_NAME)
    })()
    console.log(`✓ Programmatic migration ${MIGRATION_NAME} completed successfully`)
  } catch (err) {
    console.error(`Failed to run programmatic migration ${MIGRATION_NAME}:`, err)
  }
}
