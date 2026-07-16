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
