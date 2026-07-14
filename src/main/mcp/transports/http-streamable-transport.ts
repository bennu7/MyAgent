import type { McpToolInfo, McpTransport } from '../types'

export interface HttpStreamableTransportOptions {
  url: string
  /** Pre-resolved headers (secrets already substituted). */
  headers?: Record<string, string>
  timeoutMs?: number
  clientInfo?: { name: string; version: string }
  /**
   * When true (default), each tools/call runs initialize first to obtain a
   * fresh mcp-session-id. Intentional for short-lived session servers such as
   * Context7 — not a temporary workaround.
   */
  perCallSession?: boolean
}

type HttpSessionMode = 'unknown' | 'session' | 'stateless'

/**
 * MCP Streamable HTTP transport.
 *
 * Session-based flow (Context7):
 *   1. POST initialize → mcp-session-id response header
 *   2. POST tools/list or tools/call with MCP-Session-Id
 *
 * Stateless flow (Firecrawl and similar hosted servers):
 *   initialize may succeed without mcp-session-id; subsequent RPCs omit the header.
 *
 * Supports both SSE (`data: {...}`) and plain JSON response bodies.
 */
export class HttpStreamableTransport implements McpTransport {
  private readonly url: string
  private readonly baseHeaders: Record<string, string>
  private readonly timeoutMs: number
  private readonly clientInfo: { name: string; version: string }
  private readonly perCallSession: boolean
  private sessionMode: HttpSessionMode = 'unknown'
  private sessionId: string | null = null
  private nextId = 1

  constructor(options: HttpStreamableTransportOptions) {
    this.url = options.url
    this.baseHeaders = { ...(options.headers ?? {}) }
    this.timeoutMs = options.timeoutMs ?? 30000
    this.clientInfo = options.clientInfo ?? { name: 'myagent', version: '1.0.0' }
    this.perCallSession = options.perCallSession !== false
  }

  async connect(): Promise<void> {
    await this.ensureSession()
  }

  async close(): Promise<void> {
    this.sessionId = null
    this.sessionMode = 'unknown'
  }

  async listTools(): Promise<McpToolInfo[]> {
    const result = (await this.rpc('tools/list', {})) as {
      tools?: Array<{
        name?: string
        description?: string
        inputSchema?: Record<string, unknown>
      }>
    }
    const tools = Array.isArray(result?.tools) ? result.tools : []
    return tools
      .filter((t) => typeof t?.name === 'string' && t.name.length > 0)
      .map((t) => ({
        name: String(t.name),
        description: typeof t.description === 'string' ? t.description : undefined,
        inputSchema:
          t.inputSchema && typeof t.inputSchema === 'object'
            ? (t.inputSchema as Record<string, unknown>)
            : undefined
      }))
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.rpc('tools/call', { name, arguments: args })
  }

  private buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...this.baseHeaders,
      ...extra
    }
  }

  /**
   * Probes or refreshes the MCP session.
   *
   * Returns a session ID for session-based servers, or null for stateless servers
   * that accept RPC calls without MCP-Session-Id.
   */
  private async initializeSession(): Promise<string | null> {
    const response = await this.fetchJsonRpc({
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: this.clientInfo
      }
    })

    if (!response.ok) {
      const errText = await response.text()
      throw new Error(`MCP initialize failed (${response.status}): ${errText}`)
    }

    const bodyText = await response.text()
    const sessionId = response.headers.get('mcp-session-id')

    if (sessionId) {
      this.sessionMode = 'session'
      parseMcpResponse(bodyText)
      return sessionId
    }

    // Hosted servers such as Firecrawl complete initialize in the body only.
    parseMcpResponse(bodyText)
    this.sessionMode = 'stateless'
    return null
  }

  /**
   * Ensures the transport is ready for RPC calls and returns the active session ID
   * when the server requires one.
   */
  private resolveProbedSession(sessionId: string | null): string | null {
    if (this.sessionMode === 'stateless') {
      return null
    }
    if (!this.perCallSession && sessionId) {
      this.sessionId = sessionId
    }
    return sessionId
  }

  private async ensureSession(): Promise<string | null> {
    if (this.sessionMode === 'unknown') {
      const sessionId = await this.initializeSession()
      return this.resolveProbedSession(sessionId)
    }

    if (this.sessionMode === 'stateless') {
      return null
    }

    if (this.perCallSession) {
      return this.initializeSession()
    }
    if (this.sessionId) {
      return this.sessionId
    }
    const sessionId = await this.initializeSession()
    this.sessionId = sessionId
    return sessionId
  }

  /**
   * JSON-RPC helper. Session-based servers initialize before each call when
   * perCallSession is enabled; stateless servers skip the extra initialize hop.
   */
  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    const sessionId = await this.ensureSession()

    const response = await this.fetchJsonRpc({
      method,
      params,
      sessionId: sessionId ?? undefined
    })

    if (!response.ok) {
      const errText = await response.text()
      throw new Error(`MCP ${method} failed (${response.status}): ${errText}`)
    }

    return parseMcpResponse(await response.text())
  }

  private async fetchJsonRpc({
    method,
    params,
    sessionId
  }: {
    method: string
    params: Record<string, unknown>
    sessionId?: string
  }): Promise<Response> {
    const id = this.nextId++
    const headers = this.buildHeaders(sessionId ? { 'MCP-Session-Id': sessionId } : {})

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      return await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          params
        }),
        signal: controller.signal
      })
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`MCP request timed out after ${this.timeoutMs}ms (${method})`)
      }
      throw err
    } finally {
      clearTimeout(timer)
    }
  }
}

/** Parse SSE or plain JSON response body and return the result field. */
export function parseMcpResponse(rawText: string): unknown {
  const dataLine = rawText.split('\n').find((line) => line.startsWith('data: '))
  const jsonStr = dataLine ? dataLine.substring(6).trim() : rawText.trim()

  const parsed = JSON.parse(jsonStr) as { error?: { message?: string }; result?: unknown }
  if (parsed.error) {
    throw new Error(`MCP error: ${parsed.error.message || JSON.stringify(parsed.error)}`)
  }
  return parsed.result
}
