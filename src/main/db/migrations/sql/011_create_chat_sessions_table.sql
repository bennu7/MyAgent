CREATE TABLE IF NOT EXISTS chat_sessions (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          is_archived INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          archived_at DATETIME,
          FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        ALTER TABLE conversations ADD COLUMN session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE;

        CREATE INDEX IF NOT EXISTS idx_chat_sessions_project ON chat_sessions(project_id, is_archived, updated_at);
        CREATE INDEX IF NOT EXISTS idx_conversations_session ON conversations(session_id, created_at);
