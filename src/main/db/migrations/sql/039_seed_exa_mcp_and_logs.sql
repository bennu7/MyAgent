INSERT OR IGNORE INTO mcp_servers (
  id, name, description, enabled, transport, url, env,
  timeout_ms, sort_order, is_builtin, created_at, updated_at
) VALUES (
  'exa',
  'Exa Search',
  'Built-in Exa web search/fetch adapter (in-process MCP surface)',
  1,
  'internal',
  NULL,
  '{"EXA_API_KEY":"$EXA_API_KEY"}',
  30000,
  1,
  1,
  datetime('now'),
  datetime('now')
);

UPDATE mcp_servers
SET enabled = CASE
  WHEN (
    SELECT value FROM app_settings WHERE key = 'mcp-enabled-exa'
  ) = 'false' THEN 0
  ELSE enabled
END,
updated_at = datetime('now')
WHERE id = 'exa';

DELETE FROM app_settings WHERE key = 'mcp-enabled-exa';

INSERT OR IGNORE INTO mcp_tools_cache (server_id, tool_name, description, input_schema, discovered_at)
VALUES
  (
    'exa',
    'search',
    'Search the web with Exa (semantic + keyword). Returns titles, URLs, snippets, and optional full-text highlights.',
    '{"type":"object","properties":{"query":{"type":"string"},"numResults":{"type":"number"},"includeDomains":{"type":"array","items":{"type":"string"}}},"required":["query"]}',
    datetime('now')
  ),
  (
    'exa',
    'fetch',
    'Fetch and extract readable main content from a public HTTP/HTTPS URL.',
    '{"type":"object","properties":{"url":{"type":"string"},"maxChars":{"type":"number"}},"required":["url"]}',
    datetime('now')
  );

CREATE TABLE IF NOT EXISTS mcp_server_logs (
  id TEXT PRIMARY KEY,
  server_id TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (server_id) REFERENCES mcp_servers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_mcp_server_logs_server_created
  ON mcp_server_logs(server_id, created_at DESC);