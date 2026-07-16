ALTER TABLE tool_calls ADD COLUMN session_id TEXT;
        CREATE INDEX IF NOT EXISTS idx_tool_calls_session ON tool_calls(session_id);
