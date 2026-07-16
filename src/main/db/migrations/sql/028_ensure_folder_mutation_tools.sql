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
