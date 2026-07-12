import { spawn, ChildProcess } from 'child_process'
import * as readline from 'readline'
import type { McpToolInfo, McpTransport } from '../types'

export interface StdioTransportOptions {
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  timeoutMs?: number
  clientInfo?: { name: string; version: string }
}

/**
 * MCP Stdio transport executing a child process and communicating
 * using line-delimited JSON-RPC 2.0 messages over stdin/stdout.
 */
export class StdioTransport implements McpTransport {
  private readonly command: string
  private readonly args: string[]
  private readonly cwd?: string
  private readonly env: Record<string, string>
  private readonly timeoutMs: number
  private readonly clientInfo: { name: string; version: string }

  private child: ChildProcess | null = null
  private nextId = 1
  private pendingRequests = new Map<
    number,
    {
      resolve: (value: any) => void
      reject: (err: Error) => void
      timer: NodeJS.Timeout
    }
  >()
  private rl: readline.Interface | null = null
  private errorListener: ((err: Error) => void) | null = null
  private exitListener: ((code: number | null, signal: NodeJS.Signals | null) => void) | null = null

  constructor(options: StdioTransportOptions) {
    this.command = options.command
    this.args = options.args ?? []
    this.cwd = options.cwd
    this.env = options.env ?? {}
    this.timeoutMs = options.timeoutMs ?? 30000
    this.clientInfo = options.clientInfo ?? { name: 'myagent', version: '1.0.0' }
  }

  async connect(): Promise<void> {
    if (this.child) {
      await this.close()
    }

    const spawnEnv = { ...process.env, ...this.env }

    this.child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: spawnEnv,
      stdio: ['pipe', 'pipe', 'pipe']
    })

    this.errorListener = (err: Error) => {
      console.error(`[StdioTransport] Process error:`, err)
      this.cleanup(new Error(`MCP Process error: ${err.message}`))
    }

    this.exitListener = (code: number | null, signal: NodeJS.Signals | null) => {
      console.warn(`[StdioTransport] Process exited with code ${code}, signal ${signal}`)
      this.cleanup(new Error(`MCP Process exited with code ${code} (${signal})`))
    }

    this.child.on('error', this.errorListener)
    this.child.on('exit', this.exitListener)

    // Capture stderr
    this.child.stderr?.on('data', (data) => {
      const logLine = data.toString().trim()
      if (logLine) {
        console.warn(`[StdioTransport:stderr] ${logLine}`)
      }
    })

    this.rl = readline.createInterface({
      input: this.child.stdout!,
      terminal: false
    })

    this.rl.on('line', (line) => {
      this.handleLine(line)
    })

    // Send initialize request
    await this.initializeSession()
  }

  async close(): Promise<void> {
    this.cleanup(new Error('Connection closed by client'))
    if (this.child) {
      // Remove listeners to prevent cleanup loop
      if (this.errorListener) {
        this.child.off('error', this.errorListener)
        this.errorListener = null
      }
      if (this.exitListener) {
        this.child.off('exit', this.exitListener)
        this.exitListener = null
      }
      this.child.kill()
      this.child = null
    }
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

  private async initializeSession(): Promise<void> {
    await this.rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: this.clientInfo
    })

    // Send initialized notification
    this.sendNotification('notifications/initialized', {})
  }

  private handleLine(line: string) {
    try {
      const parsed = JSON.parse(line) as {
        jsonrpc?: string
        id?: number
        result?: unknown
        error?: { code: number; message: string; data?: unknown }
        method?: string
        params?: unknown
      }

      if (parsed.id !== undefined) {
        const pending = this.pendingRequests.get(parsed.id)
        if (pending) {
          clearTimeout(pending.timer)
          this.pendingRequests.delete(parsed.id)

          if (parsed.error) {
            pending.reject(
              new Error(`MCP error: ${parsed.error.message || JSON.stringify(parsed.error)}`)
            )
          } else {
            pending.resolve(parsed.result)
          }
        }
      } else {
        if (parsed.method) {
          console.log(
            `[StdioTransport] Received notification/request from server: ${parsed.method}`
          )
        }
      }
    } catch (err) {
      console.error('[StdioTransport] Failed to parse JSON-RPC line:', err, line)
    }
  }

  private cleanup(err: Error) {
    if (this.rl) {
      this.rl.close()
      this.rl = null
    }
    for (const [_, req] of this.pendingRequests.entries()) {
      clearTimeout(req.timer)
      req.reject(err)
    }
    this.pendingRequests.clear()
  }

  private sendNotification(method: string, params: Record<string, unknown>) {
    if (!this.child || !this.child.stdin || !this.child.stdin.writable) {
      console.warn('[StdioTransport] Cannot send notification, process not writable')
      return
    }
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      method,
      params
    })
    this.child.stdin.write(payload + '\n')
  }

  private async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (!this.child || !this.child.stdin || !this.child.stdin.writable) {
      throw new Error(`MCP Stdio server is not running or writable`)
    }

    const id = this.nextId++
    const payload = JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params
    })

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id)
        reject(new Error(`MCP stdio request timed out after ${this.timeoutMs}ms (${method})`))
      }, this.timeoutMs)

      this.pendingRequests.set(id, { resolve, reject, timer })
      this.child!.stdin!.write(payload + '\n')
    })
  }
}
