import { toolRegistry } from './tool-registry'
import type { ToolDefinition } from '../providers/types'
import { mcpClientManager } from '../mcp/mcp-client-manager'
import { listMcpRecipes } from '../mcp/recipes'
import { setupMcpFromRecipe } from '../mcp/setup-from-recipe'
import { mcpServerService } from '../services/mcp-server-service'
import { upsertCachedToolsForServer } from '../mcp/dynamic-tools'
import db from '../db'
import * as fs from 'fs'
import * as path from 'path'

const MCP_LIST_SERVERS: ToolDefinition = {
  name: 'mcp_list_servers',
  description:
    'List all MCP servers registered in MyAgent MCP Hub with their runtime status (connected/error/idle), enabled state, transport type, and tool count. Use this when the user asks about MCP servers or their status.',
  parameters: { type: 'object', properties: {} }
}

const MCP_LIST_TOOLS: ToolDefinition = {
  name: 'mcp_list_tools',
  description:
    'List discovered tools for a specific MCP server. Each tool includes name, description, and enabled/disabled state. Use after mcp_list_servers to drill down into a specific server.',
  parameters: {
    type: 'object',
    properties: {
      serverId: { type: 'string', description: 'Server ID from mcp_list_servers' }
    },
    required: ['serverId']
  }
}

const MCP_SETUP_FROM_RECIPE: ToolDefinition = {
  name: 'mcp_setup_from_recipe',
  description:
    'Set up a known MCP server from a built-in recipe. Prefer this over mcp_add_server for supported providers. Applies correct URL/transport, stores the API key in encrypted safe storage, disables heavy async tools by default, and tests the connection. Requires user confirmation.\n\nSupported recipes: firecrawl (web search, scrape, map). Pass the API key directly — never embed it in URLs or JSON headers.',
  parameters: {
    type: 'object',
    properties: {
      recipe: {
        type: 'string',
        enum: ['firecrawl'],
        description: 'Recipe id for a known MCP provider'
      },
      apiKey: {
        type: 'string',
        description: 'Provider API key (e.g. Firecrawl keys start with fc-)'
      },
      force: {
        type: 'boolean',
        description: 'Re-apply full recipe config even when the server already exists'
      }
    },
    required: ['recipe', 'apiKey']
  }
}

const MCP_ADD_SERVER: ToolDefinition = {
  name: 'mcp_add_server',
  description:
    'Register a new MCP server in the app-wide MyAgent MCP Hub (SQLite registry). Do not use filesystem or terminal tools to add MCP — use this tool. For Firecrawl, prefer mcp_setup_from_recipe instead. Stdio transport commands and credentials must be valid. This operation requires user confirmation.\n\nFirecrawl hosted MCP (HTTP): transport=http, url=https://mcp.firecrawl.dev/v2/mcp, headers={"Authorization":"Bearer fc-..."}. Never put the Firecrawl API key in the URL path and do not use /sse endpoints.',
  parameters: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        description: 'Unique server ID (lowercase, alphanumeric and hyphens only)'
      },
      name: { type: 'string', description: 'Friendly display name for the server' },
      description: { type: 'string', description: 'Short description of what the server does' },
      transport: {
        type: 'string',
        enum: ['http', 'stdio', 'sse'],
        description: 'Transport mode'
      },
      url: { type: 'string', description: 'HTTP/SSE URL (required if transport is http or sse)' },
      command: { type: 'string', description: 'Command to run (required if transport is stdio)' },
      args: {
        type: 'array',
        items: { type: 'string' },
        description: 'Arguments for stdio command'
      },
      cwd: { type: 'string', description: 'Working directory for stdio execution' },
      headers: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Custom HTTP headers (JSON object)'
      },
      env: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Environment variables for stdio (JSON object)'
      },
      timeoutMs: {
        type: 'number',
        description: 'Request timeout in milliseconds (default 30000)'
      }
    },
    required: ['id', 'name', 'transport']
  }
}

const MCP_UPDATE_SERVER: ToolDefinition = {
  name: 'mcp_update_server',
  description:
    'Update an existing MCP server configuration (name, URL, command, headers, env, timeout). This operation requires user confirmation.',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Server ID to update' },
      name: { type: 'string', description: 'Friendly display name' },
      description: { type: 'string', description: 'Short description' },
      transport: {
        type: 'string',
        enum: ['http', 'stdio', 'sse', 'internal'],
        description: 'Transport mode (internal is reserved for built-in adapters)'
      },
      url: { type: 'string', description: 'HTTP/SSE URL' },
      command: { type: 'string', description: 'Stdio command' },
      args: {
        type: 'array',
        items: { type: 'string' },
        description: 'Stdio arguments'
      },
      cwd: { type: 'string', description: 'Working directory for stdio' },
      headers: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'HTTP headers'
      },
      env: {
        type: 'object',
        additionalProperties: { type: 'string' },
        description: 'Environment variables'
      },
      timeoutMs: { type: 'number', description: 'Timeout in milliseconds' }
    },
    required: ['id']
  }
}

const MCP_CALL_TOOL: ToolDefinition = {
  name: 'mcp_call_tool',
  description:
    'Call a tool on an enabled MCP server by serverId + remote tool name. Escape hatch when a dynamic mcp_<server>_<tool> name is not injected; prefer dynamic tools when available. Requires user confirmation for external execution.',
  parameters: {
    type: 'object',
    properties: {
      serverId: { type: 'string', description: 'MCP server ID' },
      toolName: {
        type: 'string',
        description: 'Remote tool name on that server (e.g. search, resolve-library-id)'
      },
      arguments: {
        type: 'object',
        description: 'Arguments object passed to the remote tool'
      }
    },
    required: ['serverId', 'toolName']
  }
}

const MCP_ENABLE_SERVER: ToolDefinition = {
  name: 'mcp_enable_server',
  description:
    'Enable a registered MCP server. This allows the agent to use its tools. This operation requires user confirmation.',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Server ID to enable' }
    },
    required: ['id']
  }
}

const MCP_DISABLE_SERVER: ToolDefinition = {
  name: 'mcp_disable_server',
  description:
    'Disable a registered MCP server. This stops the agent from using its tools and disconnects the server. This operation requires user confirmation.',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Server ID to disable' }
    },
    required: ['id']
  }
}

const MCP_REMOVE_SERVER: ToolDefinition = {
  name: 'mcp_remove_server',
  description:
    'Remove a registered MCP server from the MCP Hub. Note: Built-in servers cannot be removed. This operation requires user confirmation.',
  parameters: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'Server ID to remove' }
    },
    required: ['id']
  }
}

const MCP_CREATE_PYTHON_SERVER: ToolDefinition = {
  name: 'mcp_create_python_server',
  description:
    'Create a scaffolding template for a custom FastMCP Python server under .myagent/mcp/<serverId>/ inside the project. This operation requires user confirmation.',
  parameters: {
    type: 'object',
    properties: {
      serverId: {
        type: 'string',
        description: 'Unique ID for the new server (lowercase, alphanumeric and hyphens only)'
      }
    },
    required: ['serverId']
  }
}

export function registerMcpAgentTools(): void {
  toolRegistry.register(MCP_LIST_SERVERS, async () => {
    try {
      const servers = mcpServerService.listServers()
      const result = servers.map((s) => {
        const status = mcpClientManager.getStatus(s.id)
        return {
          id: s.id,
          name: s.name,
          enabled: s.enabled,
          transport: s.transport,
          url: s.url,
          command: s.command,
          state: status.state,
          lastError: status.lastError,
          toolCount: status.toolCount
        }
      })
      return { success: true, servers: result }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_LIST_TOOLS, async (args) => {
    const serverId = String(args.serverId ?? '')
    if (!serverId) return { error: 'Parameter "serverId" is required' }
    try {
      const config = mcpServerService.getServer(serverId)
      if (!config) {
        return { success: false, error: `MCP server "${serverId}" not found` }
      }

      let cachedTools = db
        .prepare('SELECT tool_name, description FROM mcp_tools_cache WHERE server_id = ?')
        .all(serverId) as Array<{ tool_name: string; description: string | null }>

      // Self-healing: if cache is empty and server is enabled, connect & discover dynamically
      if (cachedTools.length === 0 && config.enabled) {
        try {
          const discovered = await mcpClientManager.discoverTools(serverId)
          upsertCachedToolsForServer(serverId, discovered)

          cachedTools = discovered.map((t) => ({
            tool_name: t.name,
            description: t.description ?? null
          }))
        } catch (discoverErr) {
          console.warn(`[MCP Tools] Dynamic tool discovery failed for "${serverId}":`, discoverErr)
        }
      }

      const disabledTools = new Set(config.disabledTools ?? [])
      const tools = cachedTools.map((t) => ({
        name: t.tool_name,
        description: t.description ?? undefined,
        enabled: !disabledTools.has(t.tool_name)
      }))

      return { success: true, tools }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_SETUP_FROM_RECIPE, async (args) => {
    const recipe = String(args.recipe ?? '')
    const apiKey = String(args.apiKey ?? '')
    const force = args.force === true

    if (!recipe) return { error: 'Parameter "recipe" is required' }
    if (!apiKey.trim()) return { error: 'Parameter "apiKey" is required' }

    const available = listMcpRecipes().map((entry) => entry.id)
    if (!available.includes(recipe)) {
      return {
        success: false,
        error: `Unknown recipe "${recipe}". Available recipes: ${available.join(', ')}`
      }
    }

    const result = await setupMcpFromRecipe({ recipeId: recipe, apiKey, force })
    return {
      ...result,
      message: result.success
        ? `MCP recipe "${recipe}" applied to server "${result.serverId}".`
        : undefined
    }
  })

  toolRegistry.register(MCP_ADD_SERVER, async (args, context) => {
    const id = String(args.id ?? '')
    const name = String(args.name ?? '')
    const transport = String(args.transport ?? '')
    const url = args.url ? String(args.url) : undefined
    const command = args.command ? String(args.command) : undefined
    const description = args.description ? String(args.description) : undefined
    const serverArgs = Array.isArray(args.args) ? args.args.map(String) : undefined
    const projectRoot = String(context.projectRoot ?? '')
    let cwd = args.cwd ? String(args.cwd) : undefined
    if (!cwd && transport === 'stdio' && projectRoot) {
      cwd = projectRoot
    }
    const headers =
      args.headers && typeof args.headers === 'object'
        ? (args.headers as Record<string, string>)
        : undefined
    const env =
      args.env && typeof args.env === 'object' ? (args.env as Record<string, string>) : undefined
    const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : undefined

    if (!id) return { error: 'Parameter "id" is required' }
    if (!/^[a-z0-9-]+$/.test(id)) {
      return { error: 'Parameter "id" must contain only lowercase letters, numbers, and hyphens' }
    }
    if (!name) return { error: 'Parameter "name" is required' }
    if (!transport) return { error: 'Parameter "transport" is required' }

    if ((transport === 'http' || transport === 'sse') && !url) {
      return { error: 'Parameter "url" is required for HTTP/SSE transport' }
    }
    if (transport === 'stdio' && !command) {
      return { error: 'Parameter "command" is required for stdio transport' }
    }

    try {
      mcpServerService.addServer({
        id,
        name,
        description,
        transport: transport as any,
        url,
        command,
        args: serverArgs,
        cwd,
        headers,
        env,
        timeoutMs
      })

      // Attempt to connect and discover tools immediately to populate the tool cache
      try {
        await mcpClientManager.discoverTools(id)
      } catch (discoveryErr) {
        console.warn(`[MCP Tools] Added server but tool discovery failed:`, discoveryErr)
      }

      const server = mcpServerService.getServer(id)
      const testResult = await mcpClientManager.testConnection(id)

      return {
        success: true,
        message: `MCP server "${id}" added successfully.`,
        server,
        testConnection: testResult
      }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_UPDATE_SERVER, async (args) => {
    const id = String(args.id ?? '')
    if (!id) return { error: 'Parameter "id" is required' }

    const patch: Parameters<typeof mcpServerService.updateServer>[1] = {}
    if (args.name !== undefined) patch.name = String(args.name)
    if (args.description !== undefined) patch.description = String(args.description)
    if (args.transport !== undefined) {
      const transport = String(args.transport)
      if (transport === 'internal') {
        return { error: 'Cannot set transport to "internal" via agent tools' }
      }
      patch.transport = transport as 'http' | 'stdio' | 'sse'
    }
    if (args.url !== undefined) patch.url = String(args.url)
    if (args.command !== undefined) patch.command = String(args.command)
    if (args.args !== undefined) {
      patch.args = Array.isArray(args.args) ? args.args.map(String) : undefined
    }
    if (args.cwd !== undefined) patch.cwd = String(args.cwd)
    if (args.headers !== undefined && typeof args.headers === 'object') {
      patch.headers = args.headers as Record<string, string>
    }
    if (args.env !== undefined && typeof args.env === 'object') {
      patch.env = args.env as Record<string, string>
    }
    if (typeof args.timeoutMs === 'number') patch.timeoutMs = args.timeoutMs

    try {
      const existing = mcpServerService.getServer(id)
      if (!existing) {
        return { success: false, error: `MCP server "${id}" not found` }
      }
      if (existing.transport === 'internal' && patch.transport && patch.transport !== 'internal') {
        return { error: `Cannot change transport of built-in internal server "${id}"` }
      }

      const updated = mcpServerService.updateServer(id, patch)
      if (!updated) {
        return { success: false, error: `Failed to update MCP server "${id}"` }
      }
      await mcpClientManager.disconnect(id)
      try {
        if (updated.enabled) {
          const tools = await mcpClientManager.discoverTools(id)
          upsertCachedToolsForServer(id, tools)
        }
      } catch (discoveryErr) {
        console.warn(`[MCP Tools] Updated server but rediscovery failed:`, discoveryErr)
      }
      return { success: true, server: updated }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_CALL_TOOL, async (args) => {
    const serverId = String(args.serverId ?? '')
    const toolName = String(args.toolName ?? '')
    const toolArgs =
      args.arguments && typeof args.arguments === 'object' && !Array.isArray(args.arguments)
        ? (args.arguments as Record<string, unknown>)
        : {}

    if (!serverId) return { error: 'Parameter "serverId" is required' }
    if (!toolName) return { error: 'Parameter "toolName" is required' }

    try {
      const config = mcpServerService.getServer(serverId)
      if (!config) {
        return { success: false, error: `MCP server "${serverId}" not found` }
      }
      if (!config.enabled) {
        return { success: false, error: `MCP server "${serverId}" is disabled` }
      }
      const result = await mcpClientManager.callTool(serverId, toolName, toolArgs)
      return { success: true, result }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_ENABLE_SERVER, async (args) => {
    const id = String(args.id ?? '')
    if (!id) return { error: 'Parameter "id" is required' }
    try {
      const success = mcpServerService.setEnabled(id, true)
      return { success }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_DISABLE_SERVER, async (args) => {
    const id = String(args.id ?? '')
    if (!id) return { error: 'Parameter "id" is required' }
    try {
      const success = mcpServerService.setEnabled(id, false)
      await mcpClientManager.disconnect(id)
      return { success }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_REMOVE_SERVER, async (args) => {
    const id = String(args.id ?? '')
    if (!id) return { error: 'Parameter "id" is required' }
    try {
      const config = mcpServerService.getServer(id)
      if (!config) {
        return { success: false, error: `MCP server "${id}" not found` }
      }
      if (config.isBuiltin) {
        return { success: false, error: `Cannot remove built-in MCP server "${id}"` }
      }
      await mcpClientManager.disconnect(id)
      const success = mcpServerService.removeServer(id)
      return { success }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(MCP_CREATE_PYTHON_SERVER, async (args, context) => {
    const serverId = String(args.serverId ?? '')
    if (!serverId) return { error: 'Parameter "serverId" is required' }
    if (!/^[a-z0-9-]+$/.test(serverId)) {
      return {
        error: 'Parameter "serverId" must contain only lowercase letters, numbers, and hyphens'
      }
    }

    const projectRoot = String(context.projectRoot || '')
    if (!projectRoot) {
      return { error: 'No active project directory found in execution context' }
    }

    const mcpDir = path.join(projectRoot, '.myagent', 'mcp', serverId)
    try {
      fs.mkdirSync(mcpDir, { recursive: true })

      const serverPyContent = `# Generated by MyAgent\nfrom mcp.server.fastmcp import FastMCP\n\n# Create an MCP server\nmcp = FastMCP("${serverId}")\n\n@mcp.tool()\ndef hello_world() -> str:\n    """A simple tool that returns hello world."""\n    return "Hello from ${serverId}!"\n\nif __name__ == "__main__":\n    mcp.run()\n`

      const requirementsContent = `mcp>=1.27.0,<2.0.0\n`

      fs.writeFileSync(path.join(mcpDir, 'server.py'), serverPyContent, 'utf-8')
      fs.writeFileSync(path.join(mcpDir, 'requirements.txt'), requirementsContent, 'utf-8')

      return {
        success: true,
        path: mcpDir,
        message: `Scaffolded FastMCP server in ${mcpDir}. To configure it, you can add it to the MCP Hub using the mcp_add_server tool with transport='stdio', command='python3', and args=['${path.join(mcpDir, 'server.py')}'].`
      }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
