import { toolRegistry } from '../../tools/tool-registry'
import type { TaskType } from '../runtime/model-routing'
import { requiresWorkspaceMutation } from '../governor/tool-capability'
import { getAllCachedMcpToolDefinitions } from '../../mcp/dynamic-tools'

/**
 * Reads Context7 enable flag from mcp_servers (preferred) with legacy
 * app_settings fallback for DBs that have not run migration 037 yet.
 */
function isContext7EnabledFromDb(dbInstance: any): boolean {
  try {
    const row = dbInstance
      .prepare('SELECT enabled FROM mcp_servers WHERE id = ?')
      .get('context7') as { enabled: number } | undefined
    if (row) return row.enabled === 1
  } catch {
    /* table may not exist in tests */
  }
  try {
    const legacy = dbInstance
      .prepare(`SELECT value FROM app_settings WHERE key = 'mcp-enabled-context7'`)
      .get() as { value: string } | undefined
    return !legacy || legacy.value === 'true'
  } catch {
    return true
  }
}

/** Exa enable flag from mcp_servers (preferred) with legacy app_settings fallback. */
function isExaEnabledFromDb(dbInstance: any): boolean {
  try {
    const row = dbInstance.prepare('SELECT enabled FROM mcp_servers WHERE id = ?').get('exa') as
      | { enabled: number }
      | undefined
    if (row) return row.enabled === 1
  } catch {
    /* table may not exist in tests */
  }
  try {
    const legacy = dbInstance
      .prepare(`SELECT value FROM app_settings WHERE key = 'mcp-enabled-exa'`)
      .get() as { value: string } | undefined
    return !legacy || legacy.value === 'true'
  } catch {
    return true
  }
}

const LEGACY_TOOL_ALIASES: Record<string, string[]> = {
  writeFile: [
    'createFile',
    'editFile',
    'patchFile',
    'createFolder',
    'createFolders',
    'createFiles'
  ],
  executeCommand: ['terminal_exec'],
  readMemory: [],
  writeMemory: [],
  createDiagram: []
}

const GIT_INSPECTION_TOOL_NAMES = [
  'gitStatus',
  'gitLog',
  'gitDiff',
  'gitBranch',
  'gitRemote',
  'gitShow',
  'gitCompare'
]
const GIT_MUTATION_VERIFICATION_TOOL_NAMES = ['gitStatus', 'gitDiff', 'gitCompare']
const BOUNDED_FILE_ANALYSIS_TOOL_NAMES = new Set(['readFile', 'readFileLines', 'grepFile'])
const GREENFIELD_SCAFFOLD_TOOL_NAMES = [
  'getProjectTree',
  'listFiles',
  'createFolder',
  'createFolders',
  'createFile',
  'createFiles',
  'editFile',
  'patchFile',
  'terminal_exec',
  'gitStatus',
  'gitDiff'
]

export interface ResolveAgentToolsInput {
  agentRowTools: string | null
  dbInstance: any
  prompt?: string
  taskType?: TaskType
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
 * Returns true when the prompt is explicitly about repository state,
 * comparisons, history, or other read-only git inspection tasks.
 */
export function hasReadOnlyGitIntent(prompt?: string): boolean {
  if (!prompt) return false
  const normalized = prompt.toLowerCase()
  return (
    normalized.includes('git ') ||
    normalized.includes('git diff') ||
    normalized.includes('git status') ||
    normalized.includes('git log') ||
    normalized.includes('git branch') ||
    normalized.includes('git remote') ||
    normalized.includes('git show') ||
    normalized.includes('git compare') ||
    normalized.includes('diff perubahan') ||
    normalized.includes('perubahan source code') ||
    normalized.includes('compare changes') ||
    normalized.includes('bandingkan perubahan') ||
    normalized.includes('bandingkan refactor') ||
    normalized.includes('commit history') ||
    normalized.includes('riwayat commit') ||
    normalized.includes('status repo') ||
    normalized.includes('repository state')
  )
}

/**
 * Returns true when the prompt mentions MCP, plugins, or active server details.
 */
export function hasMcpIntent(prompt?: string): boolean {
  if (!prompt) return false
  const normalized = prompt.toLowerCase()
  return (
    normalized.includes('mcp') ||
    normalized.includes('plugin') ||
    normalized.includes('mcp-server') ||
    normalized.includes('mcp server') ||
    normalized.includes('mcp hub') ||
    normalized.includes('mcp tool') ||
    normalized.includes('mcp_') ||
    normalized.includes('aktif mcp') ||
    normalized.includes('daftar mcp') ||
    normalized.includes('tambah mcp') ||
    normalized.includes('delete mcp') ||
    normalized.includes('hapus mcp')
  )
}

function resolveDynamicGitToolNames({
  prompt,
  taskType
}: {
  prompt?: string
  taskType?: TaskType
}): string[] {
  const dynamicNames = new Set<string>()

  if (hasReadOnlyGitIntent(prompt)) {
    for (const toolName of GIT_INSPECTION_TOOL_NAMES) {
      dynamicNames.add(toolName)
    }
  }

  if (taskType && requiresWorkspaceMutation(taskType)) {
    for (const toolName of GIT_MUTATION_VERIFICATION_TOOL_NAMES) {
      dynamicNames.add(toolName)
    }
  }

  return [...dynamicNames]
}

/**
 * Resolves allowed tools for an agent based on database configuration
 * and real-time MCP enablement settings.
 */
export function resolveAgentTools({
  agentRowTools,
  dbInstance,
  prompt,
  taskType
}: ResolveAgentToolsInput): any[] {
  const allTools = toolRegistry.list()
  let tools = allTools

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

  if (taskType === 'bounded_file_analysis') {
    tools = tools.filter((tool) => BOUNDED_FILE_ANALYSIS_TOOL_NAMES.has(tool.name))
  }

  if (taskType === 'greenfield_scaffold') {
    const visibleNames = new Set(tools.map((tool) => tool.name))
    const scaffoldTools = allTools.filter((tool) =>
      GREENFIELD_SCAFFOLD_TOOL_NAMES.includes(tool.name)
    )
    for (const tool of scaffoldTools) {
      if (!visibleNames.has(tool.name)) {
        tools.push(tool)
        visibleNames.add(tool.name)
      }
    }
  }

  // 2. Filter tools for disabled MCP / search hosts.
  // Context7 + Exa: single source of truth is mcp_servers.enabled.
  // IMPORTANT: disabling Exa must NOT hide webResearch/webFetch (DDG/Yahoo fallback).
  // It only hides legacy exa_* names and mcp_exa_* dynamic tools (via cache filter).
  try {
    const context7Enabled = isContext7EnabledFromDb(dbInstance)
    if (!context7Enabled) {
      tools = tools.filter((t) => !t.name.startsWith('context7_'))
    }

    const exaEnabled = isExaEnabledFromDb(dbInstance)
    if (!exaEnabled) {
      tools = tools.filter((t) => !t.name.startsWith('exa_') && !t.name.startsWith('mcp_exa_'))
    }
  } catch (e) {
    console.error('Failed to read MCP enabled settings from DB:', e)
  }

  const dynamicGitToolNames = resolveDynamicGitToolNames({ prompt, taskType })
  if (dynamicGitToolNames.length > 0) {
    const visibleNames = new Set(tools.map((tool) => tool.name))
    const dynamicGitTools = allTools.filter((tool) => dynamicGitToolNames.includes(tool.name))
    for (const tool of dynamicGitTools) {
      if (!visibleNames.has(tool.name)) {
        tools.push(tool)
        visibleNames.add(tool.name)
      }
    }
  }

  // 3. Inject cached dynamic MCP tools from enabled user-added servers.
  // These are NOT in toolRegistry — they are discovered from MCP servers and
  // cached in mcp_tools_cache. Dispatch routes them to mcpClientManager.callTool.
  try {
    const mcpToolDefs = getAllCachedMcpToolDefinitions()
    if (mcpToolDefs.length > 0) {
      const visibleNames = new Set(tools.map((tool) => tool.name))
      for (const def of mcpToolDefs) {
        if (!visibleNames.has(def.name)) {
          tools.push(def)
          visibleNames.add(def.name)
        }
      }
    }
  } catch (e) {
    console.error('Failed to inject cached MCP tools:', e)
  }

  // 4. Inject MCP administrative tools if the prompt indicates MCP intent
  try {
    if (hasMcpIntent(prompt)) {
      const visibleNames = new Set(tools.map((tool) => tool.name))
      const mcpAgentTools = [
        'mcp_list_servers',
        'mcp_list_tools',
        'mcp_add_server',
        'mcp_update_server',
        'mcp_enable_server',
        'mcp_disable_server',
        'mcp_remove_server',
        'mcp_call_tool',
        'mcp_create_python_server'
      ]
      const matchingTools = allTools.filter((t) => mcpAgentTools.includes(t.name))
      for (const t of matchingTools) {
        if (!visibleNames.has(t.name)) {
          tools.push(t)
          visibleNames.add(t.name)
        }
      }
    }
  } catch (e) {
    console.error('Failed to inject MCP administrative tools:', e)
  }

  return tools
}
