import type { McpTransportKind } from './types'

export interface McpServerRecipe {
  /** Recipe identifier passed to mcp_setup_from_recipe (e.g. "firecrawl"). */
  id: string
  /** Target MCP server ID in mcp_servers. */
  serverId: string
  name: string
  description: string
  transport: McpTransportKind
  url?: string
  command?: string
  args?: string[]
  timeoutMs?: number
  /** Remote tool names disabled by default after setup to avoid costly/async paths. */
  disabledToolsByDefault: string[]
  /** Tool names the agent should prefer once the server is active. */
  preferredTools: string[]
}

export const MCP_SERVER_RECIPES: Record<string, McpServerRecipe> = {
  firecrawl: {
    id: 'firecrawl',
    serverId: 'firecrawl',
    name: 'Firecrawl',
    description: 'Firecrawl hosted MCP server for web scraping, crawling, and search.',
    transport: 'http',
    url: 'https://mcp.firecrawl.dev/v2/mcp',
    timeoutMs: 30000,
    disabledToolsByDefault: ['firecrawl_agent', 'firecrawl_agent_status', 'firecrawl_agent_delete'],
    preferredTools: ['firecrawl_search', 'firecrawl_scrape', 'firecrawl_map']
  }
}

/**
 * Returns a known MCP setup recipe by id.
 */
export function getMcpRecipe(recipeId: string): McpServerRecipe | undefined {
  return MCP_SERVER_RECIPES[recipeId]
}

/**
 * Lists all registered MCP setup recipes.
 */
export function listMcpRecipes(): McpServerRecipe[] {
  return Object.values(MCP_SERVER_RECIPES)
}

/** Catalog entry exposed to the MCP Hub UI (renderer-safe, no secrets). */
export interface McpRecipeCatalogEntry {
  id: string
  serverId: string
  name: string
  description: string
  transport: McpTransportKind
  requiresApiKey: boolean
  preferredTools: string[]
  disabledToolsByDefault: string[]
  alreadyInstalled: boolean
  apiKeyConfigured: boolean
  enabled: boolean
}
