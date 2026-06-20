import { toolRegistry } from '../../tools/tool-registry'

const LEGACY_TOOL_ALIASES: Record<string, string[]> = {
  writeFile: ['createFile', 'editFile', 'patchFile'],
  executeCommand: ['terminal_exec'],
  readMemory: [],
  writeMemory: [],
  createDiagram: []
}

/**
 * Expands historical tool names into currently registered capabilities.
 *
 * Existing user databases may still contain names from the original seed
 * configuration. Keeping aliases here prevents those agents from silently
 * losing write or terminal capabilities after tool APIs are renamed.
 */
export function expandConfiguredToolNames(names: string[]): string[] {
  const expanded = names.flatMap((name) => LEGACY_TOOL_ALIASES[name] ?? [name])
  return [...new Set(expanded)]
}

/**
 * Resolves allowed tools for an agent based on database configuration
 * and real-time MCP enablement settings.
 */
export function resolveAgentTools(agentRowTools: string | null, dbInstance: any): any[] {
  let tools = toolRegistry.list()

  // 1. Filter tools configured specifically for this agent
  if (agentRowTools) {
    try {
      const allowedNames = JSON.parse(agentRowTools) as string[]
      if (Array.isArray(allowedNames)) {
        const expandedNames = expandConfiguredToolNames(allowedNames)
        tools = tools.filter((t) => expandedNames.includes(t.name))
      }
    } catch (err) {
      console.error('Failed to parse agent tools from DB:', err)
    }
  }

  // 2. Filter out tools belonging to disabled MCP servers
  const mcpDisabledPrefixes: string[] = []
  try {
    const mcpKeys = ['context7', 'exa'] as const
    for (const mcpId of mcpKeys) {
      const row = dbInstance
        .prepare(`SELECT value FROM app_settings WHERE key = 'mcp-enabled-${mcpId}'`)
        .get() as { value: string } | undefined
      // Default is enabled=true if key doesn't exist
      const isEnabled = !row || row.value === 'true'
      if (!isEnabled) {
        mcpDisabledPrefixes.push(`${mcpId}_`)
        if (mcpId === 'exa') {
          mcpDisabledPrefixes.push('__exa_disabled__')
        }
      }
    }

    if (mcpDisabledPrefixes.length > 0) {
      tools = tools.filter((t) => {
        // Exa MCP server may use specific name mapping in tools
        if (mcpDisabledPrefixes.includes('__exa_disabled__')) {
          if (
            t.name === 'webSearch' ||
            t.name === 'webFetch' ||
            t.name === 'webResearch' ||
            t.name.startsWith('exa_')
          ) {
            return false
          }
        }
        return !mcpDisabledPrefixes.some(
          (prefix) => prefix !== '__exa_disabled__' && t.name.startsWith(prefix)
        )
      })
    }
  } catch (e) {
    console.error('Failed to read MCP enabled settings from DB:', e)
  }

  return tools
}
