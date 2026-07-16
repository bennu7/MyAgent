CREATE TABLE IF NOT EXISTS execution_runs (
          id TEXT PRIMARY KEY,
          parent_run_id TEXT,
          session_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          agent_tier TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
          FOREIGN KEY(agent_id) REFERENCES agents(id)
        );

        -- Add tracking columns to tool_calls
        ALTER TABLE tool_calls ADD COLUMN agent_tier TEXT;
        ALTER TABLE tool_calls ADD COLUMN parent_run_id TEXT REFERENCES execution_runs(id) ON DELETE SET NULL;
