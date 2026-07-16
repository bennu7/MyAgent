CREATE TABLE IF NOT EXISTS image_description_cache (
          image_hash TEXT NOT NULL,
          model_id TEXT NOT NULL,
          description TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (image_hash, model_id)
        );
