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

/**
 * MCP Streamable HTTP transport.
 *
 * Flow (per-call session mode):
 *   1. POST initialize → mcp-session-id response header
 *   2. POST tools/list or tools/call with MCP-Session-Id
 *
 * Supports both SSE (`data: {...}`) and plain JSON response bodies.
 */
export class HttpStreamableTransport implements McpTransport {
  private readonly url: string
  private readonly baseHeaders: Record<string, string>
  private readonly timeoutMs: number
  private readonly clientInfo: { name: string; version: string }
  private readonly perCallSession: boolean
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
    this.sessionId = await this.initializeSession()
  }

  async close(): Promise<void> {
    this.sessionId = null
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

  private async initializeSession(): Promise<string> {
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

    const sessionId = response.headers.get('mcp-session-id')
    if (!sessionId) {
      throw new Error('MCP server did not return a session ID in the initialize response header')
    }

    // Drain body so the connection can be reused / closed cleanly.
    await response.text().catch(() => {})
    return sessionId
  }

  /**
   * JSON-RPC helper. In per-call session mode, always initializes a fresh session
   * before the target method (except for initialize itself).
   */
  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    let sessionId = this.sessionId

    if (this.perCallSession || !sessionId) {
      sessionId = await this.initializeSession()
      if (!this.perCallSession) {
        this.sessionId = sessionId
      }
    }

    const response = await this.fetchJsonRpc({
      method,
      params,
      sessionId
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
