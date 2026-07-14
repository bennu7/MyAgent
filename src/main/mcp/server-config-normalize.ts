import { getMcpAuthProfile } from './auth-profiles'
import type { McpTransportKind } from './types'

export const FIRECRAWL_V2_MCP_URL = 'https://mcp.firecrawl.dev/v2/mcp'
const FIRECRAWL_HOST = 'mcp.firecrawl.dev'
const FIRECRAWL_API_KEY_RE = /\b(fc-[a-zA-Z0-9-]+)\b/

export interface McpServerRegistrationInput {
  id?: string
  name?: string
  description?: string
  transport?: McpTransportKind
  url?: string
  command?: string
  args?: string[]
  cwd?: string
  headers?: Record<string, string>
  env?: Record<string, string>
  allowedTools?: string[]
  disabledTools?: string[]
  timeoutMs?: number
}

export interface NormalizeMcpServerRegistrationResult {
  config: McpServerRegistrationInput
  corrections: string[]
  /** Raw API key extracted during normalization — persisted to safe storage by caller. */
  extractedApiKey?: string
}

function isFirecrawlRegistration(input: McpServerRegistrationInput): boolean {
  const haystack = [input.id, input.name, input.description, input.url]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .join(' ')
    .toLowerCase()

  return haystack.includes('firecrawl') || (input.url?.includes(FIRECRAWL_HOST) ?? false)
}

/**
 * Extracts a Firecrawl API key from URL path, headers, or env.
 * Firecrawl keys always start with `fc-`.
 */
export function extractFirecrawlApiKey(input: McpServerRegistrationInput): string | null {
  if (input.url) {
    const fromUrl = input.url.match(FIRECRAWL_API_KEY_RE)
    if (fromUrl?.[1]) return fromUrl[1]
  }

  const authHeader = input.headers?.Authorization ?? input.headers?.authorization
  if (typeof authHeader === 'string') {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim()
    const fromHeader = token.match(FIRECRAWL_API_KEY_RE)
    if (fromHeader?.[1]) return fromHeader[1]
  }

  const envKey = input.env?.FIRECRAWL_API_KEY
  if (typeof envKey === 'string') {
    const fromEnv = envKey.trim().match(FIRECRAWL_API_KEY_RE)
    if (fromEnv?.[1]) return fromEnv[1]
  }

  return null
}

function hasAuthorizationHeader(headers?: Record<string, string>): boolean {
  if (!headers) return false
  const value = headers.Authorization ?? headers.authorization
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Normalizes known third-party MCP registration mistakes before persisting.
 *
 * Firecrawl hosted MCP must use Streamable HTTP at `/v2/mcp` with
 * `Authorization: Bearer fc-...`. API keys must not be embedded in the URL path.
 */
export function normalizeMcpServerRegistration(
  input: McpServerRegistrationInput
): NormalizeMcpServerRegistrationResult {
  if (!isFirecrawlRegistration(input)) {
    return { config: input, corrections: [] }
  }

  const profile = getMcpAuthProfile('firecrawl')
  const corrections: string[] = []
  const config: McpServerRegistrationInput = { ...input }
  const apiKey = extractFirecrawlApiKey(config)
  let extractedApiKey: string | undefined

  const usesHostedHttp =
    config.transport === 'http' ||
    config.transport === 'sse' ||
    Boolean(config.url?.includes(FIRECRAWL_HOST))

  if (usesHostedHttp) {
    if (config.transport === 'sse') {
      config.transport = 'http'
      corrections.push('Set transport to http for Firecrawl v2 Streamable HTTP.')
    }

    const url = config.url ?? ''
    if (!url || url.includes(FIRECRAWL_HOST)) {
      if (url !== FIRECRAWL_V2_MCP_URL) {
        config.url = FIRECRAWL_V2_MCP_URL
        corrections.push(
          'Corrected Firecrawl URL to https://mcp.firecrawl.dev/v2/mcp (API key belongs in Authorization header, not the URL path).'
        )
      }
    }

    if (apiKey && profile) {
      config.headers = { ...profile.headerTemplate }
      extractedApiKey = apiKey
      corrections.push('Stored Firecrawl API key reference in Authorization header (safe storage).')
    } else if (profile && !hasAuthorizationHeader(config.headers)) {
      config.headers = { ...profile.headerTemplate }
    }
  }

  if (config.transport === 'stdio' && apiKey && !config.env?.FIRECRAWL_API_KEY) {
    config.env = {
      ...(config.env ?? {}),
      FIRECRAWL_API_KEY: apiKey
    }
    corrections.push('Set FIRECRAWL_API_KEY env var for stdio Firecrawl MCP.')
  }

  return { config, corrections, extractedApiKey }
}
