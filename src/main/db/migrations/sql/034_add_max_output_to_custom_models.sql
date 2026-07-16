ALTER TABLE custom_models ADD COLUMN max_output INTEGER;
        UPDATE custom_models SET max_output = 8000 WHERE max_output IS NULL;
