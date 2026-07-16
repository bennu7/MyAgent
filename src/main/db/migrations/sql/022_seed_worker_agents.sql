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
