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
