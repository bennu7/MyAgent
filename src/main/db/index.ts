import Database from 'better-sqlite3'
import { join } from 'path'
import { mkdirSync, existsSync } from 'fs'
import * as os from 'os'
import { runMigrations } from './migrations/runner'

const DB_DIR = join(os.homedir(), '.myagent')
const DB_PATH = join(DB_DIR, 'data.db')

if (!existsSync(DB_DIR)) {
  mkdirSync(DB_DIR, { recursive: true })
}

const db: Database.Database = new Database(DB_PATH)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

export function initDb(): void {
  runMigrations(db)
}

export default db
