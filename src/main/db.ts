import Database from 'better-sqlite3'
import { join } from 'path'
import { mkdirSync, existsSync } from 'fs'
import * as os from 'os'

const DB_DIR = join(os.homedir(), '.myagent')
const DB_PATH = join(DB_DIR, 'data.db')

if (!existsSync(DB_DIR)) {
  mkdirSync(DB_DIR, { recursive: true })
}

const db: Database.Database = new Database(DB_PATH)
db.pragma('journal_mode = WAL')

export function initDb(): void {
  // Create migrations table
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  const migrations = [
    {
      name: '001_initial_schema',
      sql: `
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          path TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          model TEXT NOT NULL,
          role TEXT NOT NULL,
          system_prompt TEXT,
          tools TEXT, -- JSON
          permissions TEXT, -- JSON
          safety_mode TEXT,
          config TEXT -- JSON
        );

        CREATE TABLE IF NOT EXISTS terminal_sessions (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          shell TEXT,
          cwd TEXT,
          status TEXT, -- active, detached, ended
          started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          ended_at DATETIME,
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );

        CREATE TABLE IF NOT EXISTS artifacts (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          type TEXT, -- markdown, mermaid, patch, plan
          title TEXT,
          path TEXT,
          created_by_agent TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          agent_id TEXT,
          role TEXT, -- user, assistant, tool
          content TEXT,
          tool_calls TEXT, -- JSON
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(project_id) REFERENCES projects(id),
          FOREIGN KEY(agent_id) REFERENCES agents(id)
        );

        CREATE TABLE IF NOT EXISTS plugins (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT, -- mcp
          transport TEXT, -- stdio, sse, ws
          config TEXT, -- JSON
          enabled INTEGER DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS workspace_memory (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id TEXT,
          key TEXT NOT NULL,
          value TEXT,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );
      `
    },
    {
      name: '002_seed_default_agents',
      sql: `
        INSERT OR IGNORE INTO agents (id, name, model, role, system_prompt, tools, permissions, safety_mode)
        VALUES
          ('planner-agent', 'Planner', 'gemini-3.1-pro', 'planner',
           'You are a senior software architect. Plan tasks, create architecture docs, and generate diagrams.',
           '["readFile","writeFile","readMemory","writeMemory","createDiagram","searchCode"]',
           '{"terminal":false,"write":true,"delete":false}', 'approval'),
          ('executor-agent', 'Executor', 'gemini-3-flash', 'executor',
           'You are a fast code executor. Write code, run commands, and generate files efficiently.',
           '["readFile","writeFile","executeCommand","searchCode","listFiles"]',
           '{"terminal":true,"write":true,"delete":false}', 'approval'),
          ('reviewer-agent', 'Reviewer', 'gemini-3.1-pro', 'reviewer',
           'You are a code reviewer. Audit code quality, find bugs, and suggest improvements.',
           '["readFile","searchCode","readMemory"]',
           '{"terminal":false,"write":false,"delete":false}', 'safe');
      `
    },
    {
      name: '003_create_tool_calls_table',
      sql: `
        CREATE TABLE IF NOT EXISTS tool_calls (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          step INTEGER NOT NULL,
          tool_name TEXT NOT NULL,
          tool_args TEXT NOT NULL,
          tool_result TEXT,
          status TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(conversation_id) REFERENCES conversations(id),
          FOREIGN KEY(project_id) REFERENCES projects(id),
          FOREIGN KEY(agent_id) REFERENCES agents(id)
        );

        CREATE INDEX IF NOT EXISTS idx_tool_calls_conversation ON tool_calls(conversation_id);
        CREATE INDEX IF NOT EXISTS idx_tool_calls_project ON tool_calls(project_id);
        CREATE INDEX IF NOT EXISTS idx_tool_calls_created_at ON tool_calls(created_at);
      `
    },
    {
      name: '004_create_custom_models_table',
      sql: `
        CREATE TABLE IF NOT EXISTS custom_models (
          id TEXT PRIMARY KEY,
          model_id TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'openrouter',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_custom_models_model_id ON custom_models(model_id);
      `
    },
    {
      name: '005_add_tokens_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN input_tokens INTEGER;
        ALTER TABLE conversations ADD COLUMN output_tokens INTEGER;
      `
    },
    {
      name: '006_add_summary_flags_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN is_summary INTEGER DEFAULT 0;
        ALTER TABLE conversations ADD COLUMN is_archived INTEGER DEFAULT 0;
      `
    },
    {
      name: '007_add_duration_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN duration_ms INTEGER;
      `
    },
    {
      name: '008_create_app_settings_table',
      sql: `
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `
    },
    {
      name: '009_add_title_to_terminal_sessions',
      sql: `
        ALTER TABLE terminal_sessions ADD COLUMN title TEXT;
      `
    },
    {
      name: '010_create_terminal_commands_table',
      sql: `
        CREATE TABLE IF NOT EXISTS terminal_commands (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          agent_id TEXT,
          conversation_id TEXT,
          tool_call_id TEXT,
          command TEXT NOT NULL,
          cwd TEXT,
          exit_code INTEGER,
          timed_out INTEGER DEFAULT 0,
          output_tail TEXT,
          log_path TEXT,
          started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          ended_at DATETIME,
          FOREIGN KEY(session_id) REFERENCES terminal_sessions(id),
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );

        CREATE INDEX IF NOT EXISTS idx_terminal_commands_project_started
        ON terminal_commands(project_id, started_at);
      `
    }
  ]

  for (const m of migrations) {
    const executed = db.prepare('SELECT id FROM _migrations WHERE name = ?').get(m.name)
    if (!executed) {
      console.log(`Running migration: ${m.name}`)
      db.transaction(() => {
        db.exec(m.sql)
        db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(m.name)
      })()
    }
  }
}

export default db
