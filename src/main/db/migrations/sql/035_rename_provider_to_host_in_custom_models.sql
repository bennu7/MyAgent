ALTER TABLE custom_models RENAME COLUMN provider TO host;
UPDATE custom_models SET max_output = 8000 WHERE max_output IS NULL;