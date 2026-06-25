import { toolRegistry } from '../../tools/tool-registry'
import type { TaskType } from '../runtime/model-routing'
import { requiresWorkspaceMutation } from '../governor/tool-capability'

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

  return tools
}
