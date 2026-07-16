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
