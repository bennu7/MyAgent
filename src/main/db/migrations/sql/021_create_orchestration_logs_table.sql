CREATE TABLE IF NOT EXISTS orchestration_logs (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          model_id TEXT,
          task_summary TEXT,
          result_summary TEXT,
          token_used INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
