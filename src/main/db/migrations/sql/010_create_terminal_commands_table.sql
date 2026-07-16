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
