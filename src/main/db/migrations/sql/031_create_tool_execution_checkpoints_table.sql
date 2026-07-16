CREATE TABLE IF NOT EXISTS tool_execution_checkpoints (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          step_index INTEGER NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          expired_at DATETIME,
          status TEXT DEFAULT 'active' CHECK(status IN ('active', 'completed', 'discarded', 'stale')),

          -- Execution context
          user_prompt TEXT NOT NULL,
          current_model TEXT NOT NULL,
          project_root TEXT,

          -- Tool execution state
          executed_tools TEXT NOT NULL,
          pending_tools TEXT NOT NULL,
          failed_tool TEXT,

          -- Budget tracking
          budget_used TEXT NOT NULL,
          budget_max TEXT NOT NULL,

          -- Metadata
          total_tools INTEGER NOT NULL,
          success_count INTEGER NOT NULL,
          failure_reason TEXT,

          FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_checkpoints_conversation
          ON tool_execution_checkpoints(conversation_id);

        CREATE INDEX IF NOT EXISTS idx_checkpoints_status
          ON tool_execution_checkpoints(status);

        CREATE INDEX IF NOT EXISTS idx_checkpoints_created
          ON tool_execution_checkpoints(created_at);
