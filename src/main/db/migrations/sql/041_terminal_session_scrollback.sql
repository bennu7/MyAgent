ALTER TABLE terminal_sessions ADD COLUMN last_prompt TEXT;
ALTER TABLE terminal_sessions ADD COLUMN last_prompt_at DATETIME;
ALTER TABLE terminal_sessions ADD COLUMN scrollback_path TEXT;
