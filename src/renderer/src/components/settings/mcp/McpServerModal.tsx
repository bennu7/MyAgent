import { useState, useEffect } from 'react'
import { AlertCircle, Eye, EyeOff, Loader2, X } from 'lucide-react'
import { FIRECRAWL_DEFAULT_URL, isManagedMcpApiKeyServer } from './mcp-constants'
import type { McpServerModalProps, McpServerModalSubmitParams } from './mcp-types'

export default function McpServerModal({
  mode,
  server,
  onClose,
  onSubmit
}: McpServerModalProps): React.JSX.Element {
  const [id, setId] = useState(server?.id ?? '')
  const [name, setName] = useState(server?.name ?? '')
  const [description, setDescription] = useState(server?.description ?? '')
  const [transport, setTransport] = useState<'http' | 'stdio' | 'sse' | 'internal'>(
    server?.transport && server.transport !== 'internal' ? server.transport : 'http'
  )
  const [url, setUrl] = useState(server?.url ?? '')
  const [command, setCommand] = useState(server?.command ?? '')
  const [argsStr, setArgsStr] = useState((server?.args ?? []).join(' '))
  const [headersStr, setHeadersStr] = useState(
    server?.headers ? JSON.stringify(server.headers, null, 2) : ''
  )
  const [envStr, setEnvStr] = useState(server?.env ? JSON.stringify(server.env, null, 2) : '')
  const [timeoutMs, setTimeoutMs] = useState(server?.timeoutMs ?? 30000)
  const [apiKey, setApiKey] = useState('')
  const [showApiKey, setShowApiKey] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isEdit = mode === 'edit'
  const managedServerId = isEdit ? (server?.id ?? '') : id.trim()
  const usesManagedApiKey = isManagedMcpApiKeyServer(managedServerId)

  useEffect(() => {
    if (!isEdit && id.trim() === 'firecrawl') {
      setTransport('http')
      setUrl(FIRECRAWL_DEFAULT_URL)
      setName((current) => current || 'Firecrawl')
      setDescription(
        (current) =>
          current || 'Firecrawl hosted MCP server for web scraping, crawling, and search.'
      )
    }
  }, [id, isEdit])

  const handleSubmit = async () => {
    setError(null)

    if (!isEdit && !id.trim()) {
      setError('Server ID is required')
      return
    }
    if (!name.trim()) {
      setError('Name is required')
      return
    }

    let headers: Record<string, string> | undefined
    let env: Record<string, string> | undefined

    if (!usesManagedApiKey && headersStr.trim()) {
      try {
        headers = JSON.parse(headersStr)
      } catch {
        setError('Headers JSON is invalid')
        return
      }
    }
    if (envStr.trim()) {
      try {
        env = JSON.parse(envStr)
      } catch {
        setError('Environment JSON is invalid')
        return
      }
    }

    const params: McpServerModalSubmitParams = {
      name: name.trim(),
      description: description.trim() || undefined,
      transport: transport === 'internal' ? 'http' : transport,
      timeoutMs
    }

    if (!isEdit) {
      params.id = id.trim()
    }

    if (transport === 'http' || transport === 'sse') {
      if (!url.trim()) {
        setError('URL is required for HTTP/SSE transport')
        return
      }
      params.url = url.trim()
    }
    if (transport === 'stdio') {
      if (!command.trim()) {
        setError('Command is required for stdio transport')
        return
      }
      params.command = command.trim()
      params.args = argsStr.trim() ? argsStr.trim().split(/\s+/) : []
    }

    if (headers) params.headers = headers
    if (env) params.env = env

    setSubmitting(true)
    const result = await onSubmit(params)
    if (!result.success) {
      setSubmitting(false)
      setError(result.error ?? 'Failed to save server')
      return
    }

    const targetServerId = isEdit ? server!.id : id.trim()
    if (usesManagedApiKey && apiKey.trim()) {
      const keyResult = await window.api.mcp.setApiKey(targetServerId, apiKey.trim())
      if (!keyResult.success) {
        setSubmitting(false)
        setError(keyResult.error ?? 'Server saved but API key failed to save')
        return
      }
    }

    setSubmitting(false)
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-background/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-lg mx-4 rounded-2xl bg-panel border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">
              {isEdit ? 'Edit MCP Server' : 'Add custom MCP server'}
            </h2>
            {!isEdit && (
              <p className="text-[10px] text-muted-foreground mt-0.5">
                For known providers like Firecrawl, use Add from catalog instead.
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground/70 hover:text-foreground hover:bg-foreground/[0.06] transition-colors cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                Server ID
              </label>
              <input
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                disabled={isEdit}
                placeholder="e.g., my-mcp-server"
                className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., My MCP Server"
                className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Description (optional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this server do?"
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors"
            />
          </div>

          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Transport
            </label>
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as 'http' | 'stdio' | 'sse')}
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors cursor-pointer"
            >
              <option value="http">HTTP (Streamable)</option>
              <option value="sse">SSE</option>
              <option value="stdio">stdio (P3)</option>
            </select>
          </div>

          {(transport === 'http' || transport === 'sse') && (
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                URL
              </label>
              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono"
              />
            </div>
          )}
          {transport === 'stdio' && (
            <>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                  Command
                </label>
                <input
                  type="text"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="e.g., npx, python, uv"
                  className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                  Args (space-separated)
                </label>
                <input
                  type="text"
                  value={argsStr}
                  onChange={(e) => setArgsStr(e.target.value)}
                  placeholder="-y exa-mcp-server"
                  className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono"
                />
              </div>
            </>
          )}

          {usesManagedApiKey ? (
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                API Key
              </label>
              <div className="relative">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="Enter API key (fc-...)"
                  className="w-full px-3 py-2 pr-10 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showApiKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {isEdit
                  ? 'Leave empty to keep the current key. Stored encrypted — not saved in SQLite.'
                  : 'Required for connection. Stored encrypted in safe storage.'}
              </p>
            </div>
          ) : (
            <div>
              <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                Headers (JSON, optional)
              </label>
              <textarea
                value={headersStr}
                onChange={(e) => setHeadersStr(e.target.value)}
                placeholder='{"API_KEY": "$API_KEY"}'
                rows={2}
                className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono resize-none"
              />
            </div>
          )}

          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Environment Variables (JSON, optional)
            </label>
            <textarea
              value={envStr}
              onChange={(e) => setEnvStr(e.target.value)}
              placeholder='{"EXA_API_KEY": "$EXA_API_KEY"}'
              rows={2}
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono resize-none"
            />
          </div>

          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Timeout (ms)
            </label>
            <input
              type="number"
              value={timeoutMs}
              onChange={(e) => setTimeoutMs(parseInt(e.target.value, 10) || 30000)}
              min={5000}
              step={1000}
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono"
            />
          </div>

          {error && (
            <div className="flex items-start gap-1.5 text-[11px] text-destructive bg-destructive/5 rounded px-3 py-2">
              <AlertCircle className="size-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-foreground/[0.04] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:bg-accent/90 transition-colors cursor-pointer disabled:opacity-60"
          >
            {submitting && <Loader2 className="size-3.5 animate-spin" />}
            {isEdit ? 'Save Changes' : 'Add Server'}
          </button>
        </div>
      </div>
    </div>
  )
}
