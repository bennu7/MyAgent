CREATE INDEX IF NOT EXISTS idx_conversations_role_created
          ON conversations(role, created_at);
        CREATE INDEX IF NOT EXISTS idx_conversations_archived_created
          ON conversations(is_archived, created_at);
