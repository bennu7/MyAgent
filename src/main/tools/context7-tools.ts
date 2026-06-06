import { getApiKey } from '../safe-storage'
import { toolRegistry } from './tool-registry'
import type { ToolDefinition } from '../providers/types'

const CONTEXT7_MCP_URL = 'https://mcp.context7.com/mcp'

// Retrieve API key dynamically from secure storage
function getContext7ApiKey(): string | null {
  try {
    return getApiKey('context7-api-key')
  } catch {
    return null
  }
}

function buildHeaders(
  apiKey: string | null,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...extra
  }
  if (apiKey) {
    headers['CONTEXT7_API_KEY'] = apiKey
  }
  return headers
}

/** Parse SSE or plain JSON response body and return the result field */
function parseResponse(rawText: string): unknown {
  // SSE format: lines starting with "data: {...}"
  const dataLine = rawText.split('\n').find((line) => line.startsWith('data: '))
  const jsonStr = dataLine ? dataLine.substring(6).trim() : rawText.trim()

  const parsed = JSON.parse(jsonStr) as { error?: { message?: string }; result?: unknown }
  if (parsed.error) {
    throw new Error(`Context7 error: ${parsed.error.message || JSON.stringify(parsed.error)}`)
  }
  return parsed.result
}

/**
 * Context7 uses MCP Streamable HTTP transport.
 * The server requires a two-step flow:
 *   1. POST /mcp with `initialize` → server returns `mcp-session-id` in response header
 *   2. POST /mcp with `tools/call` + `MCP-Session-Id` header → get results
 *
 * Both requests must complete quickly since the session expires in seconds.
 */
async function callContext7Mcp(
  toolName: string,
  toolArgs: Record<string, unknown>
): Promise<unknown> {
  const apiKey = getContext7ApiKey()

  // ── Step 1: Initialize — obtain a fresh session ID ──────────────────────
  const initResponse = await fetch(CONTEXT7_MCP_URL, {
    method: 'POST',
    headers: buildHeaders(apiKey),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'myagent', version: '1.0.0' }
      }
    })
  })

  if (!initResponse.ok) {
    const errText = await initResponse.text()
    throw new Error(`Context7 initialize failed (${initResponse.status}): ${errText}`)
  }

  // Session ID is returned in response HEADER (not body)
  const sessionId = initResponse.headers.get('mcp-session-id')
  if (!sessionId) {
    throw new Error('Context7 did not return a session ID in the initialize response header')
  }

  // Consume body to free the connection before next request
  await initResponse.text().catch(() => {})

  // ── Step 2: Call the tool with the session ID ────────────────────────────
  const callResponse = await fetch(CONTEXT7_MCP_URL, {
    method: 'POST',
    headers: buildHeaders(apiKey, { 'MCP-Session-Id': sessionId }),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: toolName,
        arguments: toolArgs
      }
    })
  })

  if (!callResponse.ok) {
    const errText = await callResponse.text()
    throw new Error(`Context7 tools/call failed (${callResponse.status}): ${errText}`)
  }

  return parseResponse(await callResponse.text())
}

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

export function registerContext7Tools(): void {
  toolRegistry.register(CONTEXT7_RESOLVE_LIBRARY_ID, async (args) => {
    const libraryName = String(args.libraryName ?? '')
    const query = String(args.query ?? '')

    if (!libraryName) return { error: 'Parameter "libraryName" is required' }
    if (!query) return { error: 'Parameter "query" is required' }

    try {
      const result = await callContext7Mcp('resolve-library-id', { libraryName, query })
      return { success: true, result }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

  toolRegistry.register(CONTEXT7_QUERY_DOCS, async (args) => {
    const libraryId = String(args.libraryId ?? '')
    const query = String(args.query ?? '')
    const tokens = typeof args.tokens === 'number' ? args.tokens : undefined

    if (!libraryId) return { error: 'Parameter "libraryId" is required' }
    if (!query) return { error: 'Parameter "query" is required' }

    try {
      const toolArgs: Record<string, unknown> = { libraryId, query }
      if (tokens !== undefined) toolArgs.tokens = tokens

      const result = await callContext7Mcp('query-docs', toolArgs)
      return { success: true, result }
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
}
