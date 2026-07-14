import { mcpClientManager } from './mcp-client-manager'
import { invalidateServerDiscoveryCache } from './discovery-cache'
import { getMcpAuthProfile } from './auth-profiles'
import { saveMcpApiKey } from './mcp-api-key'
import { getMcpRecipe, type McpServerRecipe } from './recipes'
import { mcpServerService } from '../services/mcp-server-service'
import type { McpServerConfig, McpTestResult } from './types'

export interface SetupMcpFromRecipeInput {
  recipeId: string
  apiKey: string
  /** When true, re-applies full recipe config even if the server already exists. */
  force?: boolean
}

export interface SetupMcpFromRecipeResult {
  success: boolean
  recipe: string
  serverId: string
  created: boolean
  updated: boolean
  corrections: string[]
  testConnection?: McpTestResult
  toolsDiscovered: number
  disabledTools: string[]
  preferredTools: string[]
  error?: string
}

function recipeConfigDrifted(existing: McpServerConfig, recipe: McpServerRecipe): boolean {
  if (existing.transport !== recipe.transport) return true
  if ((existing.url ?? '') !== (recipe.url ?? '')) return true
  if (existing.name !== recipe.name) return true
  if ((existing.description ?? '') !== recipe.description) return true
  return false
}

function disabledToolsDrifted(existing: McpServerConfig, recipe: McpServerRecipe): boolean {
  const current = new Set(existing.disabledTools ?? [])
  return recipe.disabledToolsByDefault.some((tool) => !current.has(tool))
}

/**
 * Registers or updates a known MCP server from a recipe, stores credentials in
 * safe storage, applies default tool curation, and tests the connection.
 */
export async function setupMcpFromRecipe({
  recipeId,
  apiKey,
  force = false
}: SetupMcpFromRecipeInput): Promise<SetupMcpFromRecipeResult> {
  const recipe = getMcpRecipe(recipeId)
  if (!recipe) {
    return {
      success: false,
      recipe: recipeId,
      serverId: recipeId,
      created: false,
      updated: false,
      corrections: [],
      toolsDiscovered: 0,
      disabledTools: [],
      preferredTools: [],
      error: `Unknown MCP recipe: ${recipeId}`
    }
  }

  const profile = getMcpAuthProfile(recipe.serverId)
  const trimmedKey = apiKey.trim()
  if (!trimmedKey) {
    return {
      success: false,
      recipe: recipeId,
      serverId: recipe.serverId,
      created: false,
      updated: false,
      corrections: [],
      toolsDiscovered: 0,
      disabledTools: recipe.disabledToolsByDefault,
      preferredTools: recipe.preferredTools,
      error: 'API key is required'
    }
  }

  if (profile && !profile.keyPattern.test(trimmedKey)) {
    return {
      success: false,
      recipe: recipeId,
      serverId: recipe.serverId,
      created: false,
      updated: false,
      corrections: [],
      toolsDiscovered: 0,
      disabledTools: recipe.disabledToolsByDefault,
      preferredTools: recipe.preferredTools,
      error: `Invalid API key format for ${recipe.name}`
    }
  }

  const corrections: string[] = []
  const existing = mcpServerService.getServer(recipe.serverId)
  let created = false
  let updated = false

  const registration = {
    id: recipe.serverId,
    name: recipe.name,
    description: recipe.description,
    transport: recipe.transport,
    url: recipe.url,
    command: recipe.command,
    args: recipe.args,
    headers: profile?.headerTemplate,
    disabledTools: recipe.disabledToolsByDefault,
    timeoutMs: recipe.timeoutMs ?? 30000
  }

  try {
    if (existing) {
      const shouldUpdateConfig =
        force || recipeConfigDrifted(existing, recipe) || disabledToolsDrifted(existing, recipe)

      if (shouldUpdateConfig) {
        mcpServerService.updateServer(recipe.serverId, {
          name: recipe.name,
          description: recipe.description,
          transport: recipe.transport,
          url: recipe.url,
          headers: profile?.headerTemplate,
          disabledTools: recipe.disabledToolsByDefault,
          timeoutMs: recipe.timeoutMs
        })
        updated = true
        corrections.push(
          force
            ? 'Re-applied recipe configuration.'
            : 'Corrected server configuration to match recipe defaults.'
        )
      }

      if (!existing.enabled) {
        mcpServerService.setEnabled(recipe.serverId, true)
        corrections.push('Enabled MCP server.')
      }
    } else {
      mcpServerService.addServer(registration)
      created = true
      corrections.push('Registered MCP server from recipe.')
    }

    if (profile) {
      saveMcpApiKey(recipe.serverId, trimmedKey)
      corrections.push('Stored API key in encrypted safe storage.')
    }

    invalidateServerDiscoveryCache(recipe.serverId)
    await mcpClientManager.disconnect(recipe.serverId)
    const testConnection = await mcpClientManager.testConnection(recipe.serverId)
    const toolsDiscovered = testConnection.tools?.length ?? testConnection.status.toolCount ?? 0

    if (recipe.disabledToolsByDefault.length > 0) {
      corrections.push(
        `Disabled async/heavy tools by default: ${recipe.disabledToolsByDefault.join(', ')}.`
      )
    }

    return {
      success: testConnection.success,
      recipe: recipeId,
      serverId: recipe.serverId,
      created,
      updated,
      corrections,
      testConnection,
      toolsDiscovered,
      disabledTools: recipe.disabledToolsByDefault,
      preferredTools: recipe.preferredTools,
      error: testConnection.success ? undefined : testConnection.error
    }
  } catch (err: unknown) {
    return {
      success: false,
      recipe: recipeId,
      serverId: recipe.serverId,
      created,
      updated,
      corrections,
      toolsDiscovered: 0,
      disabledTools: recipe.disabledToolsByDefault,
      preferredTools: recipe.preferredTools,
      error: err instanceof Error ? err.message : String(err)
    }
  }
}
