import type Database from 'better-sqlite3'
import { SQL_MIGRATIONS } from './registry'
import { runLegacyChatMigration } from './programmatic/legacy-chat-migration'
import { runSeedAgentRouterModelsMigration } from './programmatic/seed-agentrouter-models'

/**
 * Ensures the migrations ledger table exists before any migration runs.
 */
function ensureMigrationsTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)
}

/**
 * Runs pending SQL and programmatic migrations in registry order.
 */
export function runMigrations(db: Database.Database): void {
  ensureMigrationsTable(db)

  for (const migration of SQL_MIGRATIONS) {
    const executed = db.prepare('SELECT id FROM _migrations WHERE name = ?').get(migration.name)
    if (!executed) {
      console.log(`Running migration: ${migration.name}`)
      db.transaction(() => {
        db.exec(migration.sql)
        db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(migration.name)
      })()
    }
  }

  runLegacyChatMigration(db)
  runSeedAgentRouterModelsMigration(db)
}
