import { toolRegistry } from './tool-registry'
import type { ToolDefinition } from '../providers/types'
import { mcpClientManager } from '../mcp/mcp-client-manager'
import { mcpServerService } from '../services/mcp-server-service'

const CONTEXT7_SERVER_ID = 'context7'

/**
 * Built-in Context7 tools keep stable names (`context7_*`) for agent allowlists,
 * system prompt guidance, and dispatch guards. The HTTP client lives in
 * McpClientManager / HttpStreamableTransport.
 */
const CONTEXT7_RESOLVE_LIBRARY_ID: ToolDefinition = {
  name: 'context7_resolve_library_id',
  description:
    'Resolves a package/product name to a Context7-compatible library ID and returns matching libraries.\n\nYou MUST call this function before using the "context7_query_docs" tool to obtain a valid Context7-compatible library ID, unless the user explicitly provides a library ID in the format "/org/project" or "/org/project/version" in their query.\n\nIMPORTANT: Do NOT call this tool more than 1 time per user question.',
  parameters: {
    type: 'object',
    properties: {
      libraryName: {
        type: 'string',
        description:
          "Library name to search for and retrieve a Context7-compatible library ID. Use the official library name with proper punctuation — e.g., 'Next.js' instead of 'nextjs', 'Customer.io' instead of 'customerio', 'Three.js' instead of 'threejs'."
      },
      query: {
        type: 'string',
        description:
          'The question or task you need help with. This is used to rank library results by relevance to what the user is trying to accomplish. Do not include sensitive information.'
      }
    },
    required: ['query', 'libraryName']
  }
}

const CONTEXT7_QUERY_DOCS: ToolDefinition = {
  name: 'context7_query_docs',
  description:
    'Retrieves and queries up-to-date documentation and code examples from Context7 for any programming library or framework.\n\nYou must call "context7_resolve_library_id" tool first to obtain the exact Context7-compatible library ID required to use this tool, UNLESS the user explicitly provides a library ID in the format "/org/project" or "/org/project/version" in their query.\n\nIMPORTANT: Do NOT call this tool more than 2 times per user question. Make your query specific enough to cover everything you need in a single call — do not split a topic into multiple calls.',
  parameters: {
    type: 'object',
    properties: {
      libraryId: {
        type: 'string',
        description:
          "Exact Context7-compatible library ID (e.g., '/mongodb/docs', '/vercel/next.js', '/vercel/next.js/v14.3.0-canary.87') retrieved from context7_resolve_library_id or directly from user query in the format '/org/project' or '/org/project/version'."
      },
      query: {
        type: 'string',
        description:
          'The question or task you need help with. Be specific and comprehensive — include ALL sub-topics you need in one query. Good: "prepared statements, named parameters, transactions, and iteration" Bad: "prepared statements" (too narrow, will cause repeated calls).'
      },
      tokens: {
        type: 'number',
        description:
          'Maximum number of tokens to return in the documentation response. Default is 5000. Use 8000 for complex topics that need more detail, 3000 for simple lookups.'
      }
    },
    required: ['libraryId', 'query']
  }
}

async function callContext7Tool(
  remoteToolName: string,
  toolArgs: Record<string, unknown>
): Promise<{ success: boolean; result?: unknown; error?: string }> {
  if (!mcpServerService.isContext7Enabled()) {
    return {
      success: false,
      error: 'Context7 MCP tool is disabled. Enable it in Settings > MCP Tools.'
    }
  }

  try {
    const result = await mcpClientManager.callTool(CONTEXT7_SERVER_ID, remoteToolName, toolArgs)
    return { success: true, result }
  } catch (err: unknown) {
    return { success: false, error: err instanceof Error ? err.message : String(err) }
  }
}

export function registerContext7Tools(): void {
  toolRegistry.register(CONTEXT7_RESOLVE_LIBRARY_ID, async (args) => {
    const libraryName = String(args.libraryName ?? '')
    const query = String(args.query ?? '')

    if (!libraryName) return { error: 'Parameter "libraryName" is required' }
    if (!query) return { error: 'Parameter "query" is required' }

    return callContext7Tool('resolve-library-id', { libraryName, query })
  })

  toolRegistry.register(CONTEXT7_QUERY_DOCS, async (args) => {
    const libraryId = String(args.libraryId ?? '')
    const query = String(args.query ?? '')
    const tokens = typeof args.tokens === 'number' ? args.tokens : undefined

    if (!libraryId) return { error: 'Parameter "libraryId" is required' }
    if (!query) return { error: 'Parameter "query" is required' }

    const toolArgs: Record<string, unknown> = { libraryId, query }
    if (tokens !== undefined) toolArgs.tokens = tokens

    return callContext7Tool('query-docs', toolArgs)
  })
}
