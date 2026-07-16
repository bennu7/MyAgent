ALTER TABLE custom_models ADD COLUMN context_window INTEGER;
        UPDATE custom_models SET context_window = 128000 WHERE context_window IS NULL;
