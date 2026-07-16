UPDATE agents
        SET tools = '["readFile","readFileLines","searchCode","grepFile","getProjectTree","listFiles","createFile","editFile","patchFile","terminal_exec","webResearch","webFetch","context7_resolve_library_id","context7_query_docs"]'
        WHERE id = 'executor-agent'
          AND (
            tools LIKE '%"writeFile"%'
            OR tools LIKE '%"executeCommand"%'
          );
