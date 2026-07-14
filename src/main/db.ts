import Database from 'better-sqlite3'
import { join } from 'path'
import { mkdirSync, existsSync } from 'fs'
import * as os from 'os'
import { randomUUID } from 'crypto'

const DB_DIR = join(os.homedir(), '.myagent')
const DB_PATH = join(DB_DIR, 'data.db')

if (!existsSync(DB_DIR)) {
  mkdirSync(DB_DIR, { recursive: true })
}

const db: Database.Database = new Database(DB_PATH)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

export function initDb(): void {
  // Create migrations table
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      executed_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  const migrations = [
    {
      name: '001_initial_schema',
      sql: `
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          path TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS agents (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          model TEXT NOT NULL,
          role TEXT NOT NULL,
          system_prompt TEXT,
          tools TEXT, -- JSON
          permissions TEXT, -- JSON
          safety_mode TEXT,
          config TEXT -- JSON
        );

        CREATE TABLE IF NOT EXISTS terminal_sessions (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          shell TEXT,
          cwd TEXT,
          status TEXT, -- active, detached, ended
          started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          ended_at DATETIME,
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );

        CREATE TABLE IF NOT EXISTS artifacts (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          type TEXT, -- markdown, mermaid, patch, plan
          title TEXT,
          path TEXT,
          created_by_agent TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );

        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          agent_id TEXT,
          role TEXT, -- user, assistant, tool
          content TEXT,
          tool_calls TEXT, -- JSON
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(project_id) REFERENCES projects(id),
          FOREIGN KEY(agent_id) REFERENCES agents(id)
        );

        CREATE TABLE IF NOT EXISTS plugins (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT, -- mcp
          transport TEXT, -- stdio, sse, ws
          config TEXT, -- JSON
          enabled INTEGER DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS workspace_memory (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id TEXT,
          key TEXT NOT NULL,
          value TEXT,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );
      `
    },
    {
      name: '002_seed_default_agents',
      sql: `
        INSERT OR IGNORE INTO agents (id, name, model, role, system_prompt, tools, permissions, safety_mode)
        VALUES
          ('planner-agent', 'Planner', 'gemini-3.1-pro', 'planner',
           'You are a senior software architect. Plan tasks, create architecture docs, and generate diagrams.',
           '["readFile","writeFile","readMemory","writeMemory","createDiagram","searchCode","webResearch","webFetch","context7_resolve_library_id","context7_query_docs"]',
           '{"terminal":false,"write":true,"delete":false,"web":true,"mcp":true}', 'approval'),
          ('executor-agent', 'Executor', 'gemini-3-flash', 'executor',
           'You are a fast code executor. Write code, run commands, and generate files efficiently.',
           '["readFile","readFileLines","searchCode","grepFile","getProjectTree","listFiles","createFile","editFile","patchFile","terminal_exec","webResearch","webFetch","context7_resolve_library_id","context7_query_docs"]',
           '{"terminal":true,"write":true,"delete":false,"web":true,"mcp":true}', 'approval'),
          ('reviewer-agent', 'Reviewer', 'gemini-3.1-pro', 'reviewer',
           'You are a code reviewer. Audit code quality, find bugs, and suggest improvements.',
           '["readFile","searchCode","readMemory","webResearch","webFetch"]',
           '{"terminal":false,"write":false,"delete":false,"web":true,"mcp":false}', 'safe');
      `
    },
    {
      name: '003_create_tool_calls_table',
      sql: `
        CREATE TABLE IF NOT EXISTS tool_calls (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          step INTEGER NOT NULL,
          tool_name TEXT NOT NULL,
          tool_args TEXT NOT NULL,
          tool_result TEXT,
          status TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(conversation_id) REFERENCES conversations(id),
          FOREIGN KEY(project_id) REFERENCES projects(id),
          FOREIGN KEY(agent_id) REFERENCES agents(id)
        );

        CREATE INDEX IF NOT EXISTS idx_tool_calls_conversation ON tool_calls(conversation_id);
        CREATE INDEX IF NOT EXISTS idx_tool_calls_project ON tool_calls(project_id);
        CREATE INDEX IF NOT EXISTS idx_tool_calls_created_at ON tool_calls(created_at);
      `
    },
    {
      name: '004_create_custom_models_table',
      sql: `
        CREATE TABLE IF NOT EXISTS custom_models (
          id TEXT PRIMARY KEY,
          model_id TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          provider TEXT NOT NULL DEFAULT 'openrouter',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_custom_models_model_id ON custom_models(model_id);
      `
    },
    {
      name: '005_add_tokens_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN input_tokens INTEGER;
        ALTER TABLE conversations ADD COLUMN output_tokens INTEGER;
      `
    },
    {
      name: '006_add_summary_flags_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN is_summary INTEGER DEFAULT 0;
        ALTER TABLE conversations ADD COLUMN is_archived INTEGER DEFAULT 0;
      `
    },
    {
      name: '007_add_duration_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN duration_ms INTEGER;
      `
    },
    {
      name: '008_create_app_settings_table',
      sql: `
        CREATE TABLE IF NOT EXISTS app_settings (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `
    },
    {
      name: '009_add_title_to_terminal_sessions',
      sql: `
        ALTER TABLE terminal_sessions ADD COLUMN title TEXT;
      `
    },
    {
      name: '010_create_terminal_commands_table',
      sql: `
        CREATE TABLE IF NOT EXISTS terminal_commands (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          agent_id TEXT,
          conversation_id TEXT,
          tool_call_id TEXT,
          command TEXT NOT NULL,
          cwd TEXT,
          exit_code INTEGER,
          timed_out INTEGER DEFAULT 0,
          output_tail TEXT,
          log_path TEXT,
          started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          ended_at DATETIME,
          FOREIGN KEY(session_id) REFERENCES terminal_sessions(id),
          FOREIGN KEY(project_id) REFERENCES projects(id)
        );

        CREATE INDEX IF NOT EXISTS idx_terminal_commands_project_started
        ON terminal_commands(project_id, started_at);
      `
    },
    {
      name: '011_create_chat_sessions_table',
      sql: `
        CREATE TABLE IF NOT EXISTS chat_sessions (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL,
          title TEXT NOT NULL,
          is_archived INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          archived_at DATETIME,
          FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
        );

        ALTER TABLE conversations ADD COLUMN session_id TEXT REFERENCES chat_sessions(id) ON DELETE CASCADE;

        CREATE INDEX IF NOT EXISTS idx_chat_sessions_project ON chat_sessions(project_id, is_archived, updated_at);
        CREATE INDEX IF NOT EXISTS idx_conversations_session ON conversations(session_id, created_at);
      `
    },
    {
      name: '012_add_selected_model_to_chat_sessions',
      sql: `
        ALTER TABLE chat_sessions ADD COLUMN selected_model TEXT;
      `
    },
    {
      name: '013_add_is_compacted_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN is_compacted INTEGER DEFAULT 0;
      `
    },
    {
      name: '014_add_reasoning_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN reasoning TEXT;
      `
    },
    {
      name: '015_add_reasoning_parts_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN reasoning_parts TEXT;
      `
    },
    {
      name: '016_add_tool_call_metadata',
      sql: `
        ALTER TABLE tool_calls ADD COLUMN duration_ms INTEGER;
        ALTER TABLE tool_calls ADD COLUMN result_size_bytes INTEGER;
      `
    },
    {
      name: '017_create_execution_runs_table',
      sql: `
        CREATE TABLE IF NOT EXISTS execution_runs (
          id TEXT PRIMARY KEY,
          parent_run_id TEXT,
          session_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          agent_tier TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE,
          FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
          FOREIGN KEY(agent_id) REFERENCES agents(id)
        );

        -- Add tracking columns to tool_calls
        ALTER TABLE tool_calls ADD COLUMN agent_tier TEXT;
        ALTER TABLE tool_calls ADD COLUMN parent_run_id TEXT REFERENCES execution_runs(id) ON DELETE SET NULL;
      `
    },
    {
      name: '018_add_attachments_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN attachments TEXT; -- JSON
      `
    },
    {
      name: '019_create_image_description_cache_table',
      sql: `
        CREATE TABLE IF NOT EXISTS image_description_cache (
          image_hash TEXT NOT NULL,
          model_id TEXT NOT NULL,
          description TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (image_hash, model_id)
        );
      `
    },
    {
      name: '020_add_capabilities_to_custom_models',
      sql: `
        ALTER TABLE custom_models ADD COLUMN capabilities TEXT NOT NULL DEFAULT '[]';
      `
    },
    {
      name: '021_create_orchestration_logs_table',
      sql: `
        CREATE TABLE IF NOT EXISTS orchestration_logs (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          model_id TEXT,
          task_summary TEXT,
          result_summary TEXT,
          token_used INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `
    },
    {
      name: '022_seed_worker_agents',
      sql: `
        INSERT OR IGNORE INTO agents (id, name, model, role, system_prompt, tools, permissions, safety_mode)
        VALUES
          ('research-worker', 'Research Worker', 'gemini-3-flash', 'research',
           'You are a research worker agent. Analyze code, read files, search the codebase, and perform web research.',
           '["readFile","searchCode","listFiles","webResearch","webFetch"]',
           '{"terminal":false,"write":false,"delete":false,"web":true,"mcp":true}', 'autonomous'),
          ('coder-worker', 'Coder Worker', 'gemini-3-flash', 'coder',
           'You are a coder worker agent. Implement code edits, create files, and write code efficiently.',
           '["readFile","createFile","editFile","patchFile"]',
           '{"terminal":false,"write":true,"delete":false,"web":false,"mcp":false}', 'autonomous');
      `
    },
    {
      name: '023_migrate_legacy_executor_tools',
      sql: `
        UPDATE agents
        SET tools = '["readFile","readFileLines","searchCode","grepFile","getProjectTree","listFiles","createFile","editFile","patchFile","terminal_exec","webResearch","webFetch","context7_resolve_library_id","context7_query_docs"]'
        WHERE id = 'executor-agent'
          AND (
            tools LIKE '%"writeFile"%'
            OR tools LIKE '%"executeCommand"%'
          );
      `
    },
    {
      name: '024_add_model_provider_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN model_id TEXT;
        ALTER TABLE conversations ADD COLUMN provider_id TEXT;
        CREATE INDEX IF NOT EXISTS idx_conversations_model ON conversations(model_id);
        CREATE INDEX IF NOT EXISTS idx_conversations_provider ON conversations(provider_id);
      `
    },
    {
      name: '025_add_token_query_indexes',
      sql: `
        CREATE INDEX IF NOT EXISTS idx_conversations_role_created
          ON conversations(role, created_at);
        CREATE INDEX IF NOT EXISTS idx_conversations_archived_created
          ON conversations(is_archived, created_at);
      `
    },
    {
      name: '026_ensure_executor_web_and_mcp_tools',
      sql: `
        -- The default executor agent was missing webResearch/webFetch and Context7
        -- documentation tools, so models routed through it could not call Exa or MCP.
        -- Append the missing tools to existing executor rows without overwriting
        -- user-customized tool lists.
        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"webResearch","webFetch","context7_resolve_library_id","context7_query_docs"]')
        WHERE id = 'executor-agent'
          AND tools NOT LIKE '%"webResearch"%';

        -- Normalize executor permissions so the web/MCP flags are present for
        -- future permission-based filtering.
        UPDATE agents
        SET permissions = '{"terminal":true,"write":true,"delete":false,"web":true,"mcp":true}'
        WHERE id = 'executor-agent'
          AND (permissions IS NULL OR permissions NOT LIKE '%"web"%');
      `
    },
    {
      name: '027_add_context_window_to_custom_models',
      sql: `
        ALTER TABLE custom_models ADD COLUMN context_window INTEGER;
        UPDATE custom_models SET context_window = 128000 WHERE context_window IS NULL;
      `
    },
    {
      name: '028_ensure_folder_mutation_tools',
      sql: `
        -- Expose native filesystem mutation tools so agents do not fall back to
        -- terminal mkdir/rm for common folder workflows.
        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"createFolder","createFolders","createFiles"]')
        WHERE id IN ('executor-agent', 'planner-agent', 'coder-worker')
          AND tools NOT LIKE '%"createFolder"%';

        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"createFolders"]')
        WHERE id IN ('executor-agent', 'planner-agent', 'coder-worker')
          AND tools NOT LIKE '%"createFolders"%';

        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"createFiles"]')
        WHERE id IN ('executor-agent', 'planner-agent', 'coder-worker')
          AND tools NOT LIKE '%"createFiles"%';

        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"moveFile"]')
        WHERE id IN ('executor-agent', 'planner-agent')
          AND tools NOT LIKE '%"moveFile"%';

        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"deleteFile","deleteFolder"]')
        WHERE id = 'executor-agent'
          AND tools NOT LIKE '%"deleteFolder"%';
      `
    },
    {
      name: '029_ensure_batch_scaffold_tools',
      sql: `
        -- Existing databases may already have migration 028 applied before the
        -- batch tools existed. Keep this additive migration separate so agents
        -- receive the new scaffold tools after upgrade.
        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"createFolders"]')
        WHERE id IN ('executor-agent', 'planner-agent', 'coder-worker')
          AND tools NOT LIKE '%"createFolders"%';

        UPDATE agents
        SET tools = REPLACE(tools, ']', ',"createFiles"]')
        WHERE id IN ('executor-agent', 'planner-agent', 'coder-worker')
          AND tools NOT LIKE '%"createFiles"%';
      `
    },
    {
      name: '030_create_custom_providers_table',
      sql: `
        CREATE TABLE IF NOT EXISTS custom_providers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          base_url TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `
    },
    {
      name: '031_create_tool_execution_checkpoints_table',
      sql: `
        CREATE TABLE IF NOT EXISTS tool_execution_checkpoints (
          id TEXT PRIMARY KEY,
          conversation_id TEXT NOT NULL,
          message_id TEXT NOT NULL,
          step_index INTEGER NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          expired_at DATETIME,
          status TEXT DEFAULT 'active' CHECK(status IN ('active', 'completed', 'discarded', 'stale')),

          -- Execution context
          user_prompt TEXT NOT NULL,
          current_model TEXT NOT NULL,
          project_root TEXT,

          -- Tool execution state
          executed_tools TEXT NOT NULL,
          pending_tools TEXT NOT NULL,
          failed_tool TEXT,

          -- Budget tracking
          budget_used TEXT NOT NULL,
          budget_max TEXT NOT NULL,

          -- Metadata
          total_tools INTEGER NOT NULL,
          success_count INTEGER NOT NULL,
          failure_reason TEXT,

          FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_checkpoints_conversation
          ON tool_execution_checkpoints(conversation_id);

        CREATE INDEX IF NOT EXISTS idx_checkpoints_status
          ON tool_execution_checkpoints(status);

        CREATE INDEX IF NOT EXISTS idx_checkpoints_created
          ON tool_execution_checkpoints(created_at);
      `
    },
    {
      name: '032_add_session_id_to_tool_calls',
      sql: `
        ALTER TABLE tool_calls ADD COLUMN session_id TEXT;
        CREATE INDEX IF NOT EXISTS idx_tool_calls_session ON tool_calls(session_id);
      `
    },
    {
      name: '033_add_cache_tokens_to_conversations',
      sql: `
        ALTER TABLE conversations ADD COLUMN cached_read_tokens INTEGER;
        ALTER TABLE conversations ADD COLUMN cache_creation_tokens INTEGER;
      `
    },
    {
      name: '034_add_max_output_to_custom_models',
      sql: `
        ALTER TABLE custom_models ADD COLUMN max_output INTEGER;
        UPDATE custom_models SET max_output = 8000 WHERE max_output IS NULL;
      `
    },
    {
      // Renamed from `provider` to `host` to disambiguate the routing backend
      // (e.g. openrouter, opencode, agentrouter) from a model's own display metadata.
      name: '035_rename_provider_to_host_in_custom_models',
      sql: `
        ALTER TABLE custom_models RENAME COLUMN provider TO host;
        UPDATE custom_models SET max_output = 8000 WHERE max_output IS NULL;
      `
    },
    {
      // MCP Hub foundation: drop unused plugins table, create mcp_servers registry,
      // seed Context7 as first-party HTTP server, migrate mcp-enabled-context7.
      name: '037_create_mcp_servers_table',
      sql: `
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
      `
    },
    {
      // P2: Cache discovered MCP tools so the UI and resolver can display
      // available tools without re-connecting to the server every run.
      name: '038_create_mcp_tools_cache',
      sql: `
        CREATE TABLE IF NOT EXISTS mcp_tools_cache (
          server_id TEXT NOT NULL,
          tool_name TEXT NOT NULL,
          description TEXT,
          input_schema TEXT,
          discovered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (server_id, tool_name),
          FOREIGN KEY (server_id) REFERENCES mcp_servers(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_mcp_tools_cache_server
          ON mcp_tools_cache(server_id);
      `
    },
    {
      // P3 residual: seed Exa as built-in internal MCP adapter, migrate
      // mcp-enabled-exa, add log ring table, seed Exa tool cache rows.
      name: '039_seed_exa_mcp_and_logs',
      sql: `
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
      `
    }
  ]

  for (const m of migrations) {
    const executed = db.prepare('SELECT id FROM _migrations WHERE name = ?').get(m.name)
    if (!executed) {
      console.log(`Running migration: ${m.name}`)
      db.transaction(() => {
        db.exec(m.sql)
        db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(m.name)
      })()
    }
  }

  // Programmatic migration for legacy messages to default chat sessions
  const executedLegacy = db
    .prepare('SELECT id FROM _migrations WHERE name = ?')
    .get('011_legacy_chat_migration')
  if (!executedLegacy) {
    console.log('Running programmatic migration: 011_legacy_chat_migration')
    try {
      db.transaction(() => {
        const orphanMessages = db
          .prepare('SELECT id, project_id, agent_id FROM conversations WHERE session_id IS NULL')
          .all() as Array<{
          id: string
          project_id: string
          agent_id: string
        }>

        if (orphanMessages.length > 0) {
          const groups = new Map<string, Array<{ id: string }>>()
          for (const msg of orphanMessages) {
            const key = `${msg.project_id}::${msg.agent_id}`
            if (!groups.has(key)) {
              groups.set(key, [])
            }
            groups.get(key)!.push(msg)
          }

          const agents = db.prepare('SELECT id, name FROM agents').all() as Array<{
            id: string
            name: string
          }>
          const agentNameMap = new Map(agents.map((a) => [a.id, a.name]))

          const insertSession = db.prepare(`
            INSERT OR IGNORE INTO chat_sessions (id, project_id, title, is_archived)
            VALUES (?, ?, ?, 0)
          `)
          const updateMessage = db.prepare(`
            UPDATE conversations SET session_id = ? WHERE id = ?
          `)

          for (const [key, msgs] of groups.entries()) {
            const [projectId, agentId] = key.split('::')
            const agentName = agentNameMap.get(agentId) || agentId
            const sessionId = randomUUID()
            const sessionTitle = `Obrolan Default (${agentName})`

            insertSession.run(sessionId, projectId, sessionTitle)

            for (const msg of msgs) {
              updateMessage.run(sessionId, msg.id)
            }
          }
        }

        db.prepare('INSERT INTO _migrations (name) VALUES (?)').run('011_legacy_chat_migration')
      })()
      console.log('✓ Programmatic migration 011_legacy_chat_migration completed successfully')
    } catch (err) {
      console.error('Failed to run programmatic migration 011_legacy_chat_migration:', err)
    }
  }

  // Programmatic migration: seed AgentRouter's previously hardcoded model registry
  // as real custom_models rows (host = 'agentrouter'). This makes context/output
  // token metadata user-editable from Settings instead of living in source code.
  const executedAgentRouterSeed = db
    .prepare('SELECT id FROM _migrations WHERE name = ?')
    .get('036_seed_agentrouter_default_models')
  if (!executedAgentRouterSeed) {
    console.log('Running programmatic migration: 036_seed_agentrouter_default_models')
    try {
      db.transaction(() => {
        const defaultAgentRouterModels: Array<{
          modelId: string
          displayName: string
          contextWindow: number
          maxOutput: number
        }> = [
          { modelId: 'glm-5.1', displayName: 'GLM 5.1', contextWindow: 1000000, maxOutput: 128000 },
          { modelId: 'glm-5.2', displayName: 'GLM 5.2', contextWindow: 1000000, maxOutput: 128000 },
          {
            modelId: 'deepseek-v4-flash',
            displayName: 'DeepSeek V4 Flash',
            contextWindow: 1000000,
            maxOutput: 128000
          },
          {
            modelId: 'deepseek-v4-pro',
            displayName: 'DeepSeek V4 Pro',
            contextWindow: 1000000,
            maxOutput: 384000
          },
          {
            modelId: 'claude-sonnet-4-5',
            displayName: 'Claude Sonnet 4.5',
            contextWindow: 200000,
            maxOutput: 64000
          },
          {
            modelId: 'claude-sonnet-4-6',
            displayName: 'Claude Sonnet 4.6',
            contextWindow: 1000000,
            maxOutput: 64000
          },
          {
            modelId: 'claude-opus-4-6',
            displayName: 'Claude Opus 4.6',
            contextWindow: 1000000,
            maxOutput: 128000
          },
          {
            modelId: 'claude-opus-4-7',
            displayName: 'Claude Opus 4.7',
            contextWindow: 1000000,
            maxOutput: 128000
          },
          {
            modelId: 'claude-opus-4-8',
            displayName: 'Claude Opus 4.8',
            contextWindow: 1000000,
            maxOutput: 128000
          },
          {
            modelId: 'claude-haiku-4-5-20251001',
            displayName: 'Claude Haiku 4.5',
            contextWindow: 200000,
            maxOutput: 64000
          },
          { modelId: 'gpt-5.5', displayName: 'GPT-5.5', contextWindow: 1050000, maxOutput: 128000 },
          { modelId: 'gpt-5.4', displayName: 'GPT-5.4', contextWindow: 1050000, maxOutput: 128000 }
        ]

        const insertModel = db.prepare(`
            INSERT OR IGNORE INTO custom_models
              (id, model_id, display_name, host, capabilities, context_window, max_output)
            VALUES (?, ?, ?, 'agentrouter', '[]', ?, ?)
          `)

        for (const model of defaultAgentRouterModels) {
          insertModel.run(
            randomUUID(),
            model.modelId,
            model.displayName,
            model.contextWindow,
            model.maxOutput
          )
        }

        db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(
          '036_seed_agentrouter_default_models'
        )
      })()
      console.log(
        '✓ Programmatic migration 036_seed_agentrouter_default_models completed successfully'
      )
    } catch (err) {
      console.error(
        'Failed to run programmatic migration 036_seed_agentrouter_default_models:',
        err
      )
    }
  }
}

export default db
