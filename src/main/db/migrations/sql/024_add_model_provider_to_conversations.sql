ALTER TABLE conversations ADD COLUMN model_id TEXT;
        ALTER TABLE conversations ADD COLUMN provider_id TEXT;
        CREATE INDEX IF NOT EXISTS idx_conversations_model ON conversations(model_id);
        CREATE INDEX IF NOT EXISTS idx_conversations_provider ON conversations(provider_id);
