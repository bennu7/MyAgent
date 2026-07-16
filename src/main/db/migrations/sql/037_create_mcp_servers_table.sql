DROP TABLE IF EXISTS plugins;

CREATE TABLE IF NOT EXISTS mcp_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  enabled INTEGER DEFAULT 1,
  transport TEXT NOT NULL DEFAULT 'http',
  url TEXT,
  command TEXT,
  args TEXT,
  cwd TEXT,
  headers TEXT,
  env TEXT,
  allowed_tools TEXT,
  disabled_tools TEXT,
  timeout_ms INTEGER DEFAULT 30000,
  sort_order INTEGER DEFAULT 0,
  is_builtin INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mcp_servers_enabled ON mcp_servers(enabled);
CREATE INDEX IF NOT EXISTS idx_mcp_servers_sort ON mcp_servers(sort_order);

INSERT OR IGNORE INTO mcp_servers (
  id, name, description, enabled, transport, url, headers,
  timeout_ms, sort_order, is_builtin, created_at, updated_at
) VALUES (
  'context7',
  'Context7',
  'Official developer documentation lookup via MCP Streamable HTTP',
  1,
  'http',
  'https://mcp.context7.com/mcp',
  '{"CONTEXT7_API_KEY":"$CONTEXT7_API_KEY"}',
  30000,
  0,
  1,
  datetime('now'),
  datetime('now')
);

UPDATE mcp_servers
SET enabled = CASE
  WHEN (
    SELECT value FROM app_settings WHERE key = 'mcp-enabled-context7'
  ) = 'false' THEN 0
  ELSE enabled
END,
updated_at = datetime('now')
WHERE id = 'context7';

DELETE FROM app_settings WHERE key = 'mcp-enabled-context7';