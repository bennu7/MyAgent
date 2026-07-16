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
