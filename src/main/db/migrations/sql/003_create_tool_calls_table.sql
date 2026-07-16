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
