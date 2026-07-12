import { URL } from 'url'

export interface WebExecutionBudget {
  rounds: number
  seenQueries: Set<string>
  seenUrls: Set<string>
}

const WEB_TOOL_NAMES = new Set(['webResearch', 'webFetch'])

/**
 * Checks if a given tool name is classified as a web research/fetch tool.
 */
export function isWebToolName(name: string): boolean {
  return WEB_TOOL_NAMES.has(name)
}

/**
 * Checks if a tool name represents an external network call — web research,
 * web fetch, Context7 MCP, or any user-added MCP server tool. These tools
 * share the stricter concurrency cap (MAX_CONCURRENT_WEB) and should be
 * tracked by an external budget to prevent unbounded API calls.
 */
export function isExternalToolName(name: string): boolean {
  return isWebToolName(name) || name.startsWith('context7_') || name.startsWith('mcp_')
}

/**
 * Normalizes query string for deduplication in web research budget calculation.
 */
export function normalizeWebBudgetQuery(value: unknown): string | null {
  const query = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
  return query || null
}

/**
 * Normalizes a URL for deduplication and comparison purposes.
 */
export function normalizeWebBudgetUrl(value: unknown): string | null {
  const rawUrl = String(value ?? '').trim()
  if (!rawUrl) return null
  try {
    const parsed = new URL(rawUrl)
    parsed.hash = ''
    return parsed.toString()
  } catch {
    return null
  }
}

interface BuildWebBudgetResultInput {
  useEnglish: boolean
  detail: 'duplicate_query' | 'duplicate_url' | 'round_limit'
}

/**
 * Builds localized response objects when web research budgets or quotas are violated.
 */
export function buildWebBudgetResult({ useEnglish, detail }: BuildWebBudgetResultInput): {
  error: string
} {
  if (useEnglish) {
    if (detail === 'duplicate_query') {
      return {
        error: 'Duplicate web research query skipped. Synthesize the answer from existing sources.'
      }
    }
    if (detail === 'duplicate_url') {
      return { error: 'Duplicate web source skipped. Synthesize the answer from existing sources.' }
    }
    return {
      error: 'Web research round limit reached. Synthesize the answer from existing sources.'
    }
  }

  if (detail === 'duplicate_query') {
    return { error: 'Query web yang sama dilewati. Susun jawaban dari sumber yang sudah ada.' }
  }
  if (detail === 'duplicate_url') {
    return { error: 'URL web yang sama dilewati. Susun jawaban dari sumber yang sudah ada.' }
  }
  return { error: 'Batas ronde riset web tercapai. Susun jawaban dari sumber yang sudah ada.' }
}

/**
 * Filters out duplicate tool calls within a single response structure.
 */
export function dedupeToolCallsInResponse<
  T extends { name: string; args: Record<string, unknown> }
>(toolCalls: T[]): T[] {
  const accepted: T[] = []
  let handledWebResearch = false
  const seenWebFetchUrls = new Set<string>()

  for (const toolCall of toolCalls) {
    if (toolCall.name === 'webResearch') {
      if (handledWebResearch) continue
      handledWebResearch = true
      accepted.push(toolCall)
      continue
    }

    if (toolCall.name === 'webFetch') {
      const normalizedUrl = normalizeWebBudgetUrl(toolCall.args?.url)
      if (normalizedUrl && seenWebFetchUrls.has(normalizedUrl)) continue
      if (normalizedUrl) {
        seenWebFetchUrls.add(normalizedUrl)
      }
    }

    accepted.push(toolCall)
  }

  return accepted
}
