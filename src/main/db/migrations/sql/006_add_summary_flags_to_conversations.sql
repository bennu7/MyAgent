ALTER TABLE conversations ADD COLUMN is_summary INTEGER DEFAULT 0;
        ALTER TABLE conversations ADD COLUMN is_archived INTEGER DEFAULT 0;
