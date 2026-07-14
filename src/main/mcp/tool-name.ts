/**
 * Utilities for building and parsing dynamic MCP tool names.
 *
 * Convention: `mcp_<serverId>_<toolName>`
 *
 * Server IDs are validated to contain only `[a-z0-9-]` (no underscores) so that
 * the first underscore after the `mcp_` prefix unambiguously separates the
 * server ID from the tool name. Tool names from MCP servers may contain
 * hyphens, dots, or any character — they are preserved verbatim.
 */

const MCP_PREFIX = 'mcp_'

/**
 * Server ID validation: only lowercase alphanumeric and hyphens.
 * Underscores are forbidden to keep tool-name parsing unambiguous.
 */
export function isValidMcpServerId(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/.test(id)
}

/**
 * Builds a dynamic MCP tool name: `mcp_<serverId>_<toolName>`.
 */
export function buildMcpToolName(serverId: string, toolName: string): string {
  return `${MCP_PREFIX}${serverId}_${toolName}`
}

const ADMIN_MCP_TOOLS = new Set([
  'mcp_list_servers',
  'mcp_list_tools',
  'mcp_add_server',
  'mcp_update_server',
  'mcp_enable_server',
  'mcp_disable_server',
  'mcp_remove_server',
  'mcp_call_tool',
  'mcp_create_python_server',
  'mcp_setup_from_recipe'
])

/**
 * Parses a dynamic MCP tool name back into `{ serverId, toolName }`.
 *
 * Returns `null` if the name doesn't start with `mcp_` or has no tool name
 * segment after the server ID. Context7 tools (`context7_*`) are NOT
 * dynamic MCP tools and will return `null`.
 */
export function parseMcpToolName(name: string): { serverId: string; toolName: string } | null {
  if (!name.startsWith(MCP_PREFIX)) return null
  if (ADMIN_MCP_TOOLS.has(name)) return null
  const rest = name.slice(MCP_PREFIX.length)
  const sep = rest.indexOf('_')
  if (sep <= 0) return null
  const serverId = rest.slice(0, sep)
  const toolName = rest.slice(sep + 1)
  if (!toolName) return null
  return { serverId, toolName }
}

/**
 * Returns true if the tool name is a user-added dynamic MCP tool
 * (starts with `mcp_` but is NOT `context7_`).
 *
 * Context7 tools are first-party and statically registered in toolRegistry;
 * user-added MCP tools are discovered at runtime and routed to
 * mcpClientManager.callTool.
 */
export function isDynamicMcpTool(name: string): boolean {
  return name.startsWith(MCP_PREFIX) && !name.startsWith('context7_') && !ADMIN_MCP_TOOLS.has(name)
}
