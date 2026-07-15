import { useState, useEffect, useCallback, useRef } from 'react'
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Globe,
  Key,
  Loader2,
  Pencil,
  RefreshCw,
  ScrollText,
  Server,
  Trash2,
  Wrench
} from 'lucide-react'
import {
  useMcpStore,
  type McpCachedTool,
  type McpLogEntry,
  type McpServerEntry
} from '@renderer/stores/mcp-store'
import { useSettingsStore } from '@renderer/stores/settings-store'
import ProviderApiKeyForm from '../ProviderApiKeyForm'
import McpApiKeyForm from '../McpApiKeyForm'
import { isManagedMcpApiKeyServer } from './mcp-constants'
import { formatLogsForCopy, sortLogsChronological } from './mcp-log-utils'
import type { LogLevelFilter } from './mcp-types'
import McpLogsDrawer from './McpLogsDrawer'
import { McpConnectionStatusBadge } from './McpStatusBadge'

export interface McpServerCardProps {
  server: McpServerEntry
  cachedTools: McpCachedTool[]
  onToggle: () => void
  onTest: () => void
  onEdit: () => void
  onRemove: () => void
  onLoadTools: () => void
  onRefreshTools: () => Promise<{ success: boolean; error?: string }>
  onToggleTool: (toolName: string, enabled: boolean) => void
  logs: McpLogEntry[] | undefined
  onLoadLogs: () => Promise<{ success: boolean; error?: string }>
  onClearLogs: () => Promise<{ success: boolean; error?: string }>
  isTesting: boolean
  isRemoving: boolean
}

export default function McpServerCard({
  server,
  cachedTools,
  onToggle,
  onTest,
  onEdit,
  onRemove,
  onLoadTools,
  onRefreshTools,
  onToggleTool,
  logs,
  onLoadLogs,
  onClearLogs,
  isTesting,
  isRemoving
}: McpServerCardProps): React.JSX.Element {
  const isExaServer = server.id === 'exa'
  const isFirecrawlServer = isManagedMcpApiKeyServer(server.id)
  const exaApiKey = useSettingsStore((state) => state.providers.exa?.apiKey ?? null)
  const firecrawlKeyConfigured = server.apiKeyConfigured ?? false
  const status = server.status
  const isConnected = status?.connected ?? false
  const hasError = status?.state === 'error'
  const [showTools, setShowTools] = useState(false)
  const [showLogs, setShowLogs] = useState(false)
  const [showApiKey, setShowApiKey] = useState(false)
  const [showFirecrawlApiKey, setShowFirecrawlApiKey] = useState(false)
  const { loadServers } = useMcpStore()
  const [refreshing, setRefreshing] = useState(false)
  const [logsLoading, setLogsLoading] = useState(false)
  const [logsError, setLogsError] = useState<string | null>(null)
  const [logFilter, setLogFilter] = useState<LogLevelFilter>('all')
  const [copyFeedback, setCopyFeedback] = useState(false)
  const logsEndRef = useRef<HTMLDivElement>(null)
  const disabledSet = new Set(server.disabledTools ?? [])

  const handleRefresh = async () => {
    setRefreshing(true)
    await onRefreshTools()
    setRefreshing(false)
    setShowTools(true)
    if (showLogs) {
      await fetchLogs()
    }
  }

  const fetchLogs = useCallback(async () => {
    setLogsLoading(true)
    setLogsError(null)
    const result = await onLoadLogs()
    if (!result.success) {
      setLogsError(result.error ?? 'Failed to load logs')
    }
    setLogsLoading(false)
  }, [onLoadLogs])

  const openLogs = useCallback(async () => {
    setShowLogs(true)
    await fetchLogs()
  }, [fetchLogs])

  const handleToggleLogs = useCallback(async () => {
    if (showLogs) {
      setShowLogs(false)
      return
    }
    await openLogs()
  }, [showLogs, openLogs])

  const handleTest = useCallback(async () => {
    await onTest()
    if (showLogs) {
      await fetchLogs()
    }
  }, [onTest, showLogs, fetchLogs])

  useEffect(() => {
    if (showTools && cachedTools.length === 0) {
      onLoadTools()
    }
  }, [showTools, cachedTools.length, onLoadTools])

  useEffect(() => {
    if (showLogs && logs !== undefined && !logsLoading) {
      logsEndRef.current?.scrollIntoView({ block: 'end' })
    }
  }, [showLogs, logs, logsLoading])

  return (
    <div className="p-4 rounded-xl border border-border bg-muted/10 space-y-3 transition-all">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2">
            {server.transport === 'http' || server.transport === 'sse' ? (
              <Globe className="size-4 text-muted-foreground shrink-0" />
            ) : (
              <Server className="size-4 text-muted-foreground shrink-0" />
            )}
            <h4 className="text-sm font-semibold text-foreground truncate">{server.name}</h4>
            {server.isBuiltin && (
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-accent/15 text-accent font-medium shrink-0">
                Built-in
              </span>
            )}
            {isExaServer && (
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                  server.enabled && exaApiKey
                    ? 'bg-green-500'
                    : server.enabled
                      ? 'bg-blue-400'
                      : 'bg-muted-foreground/30'
                }`}
                title={
                  server.enabled && exaApiKey
                    ? 'API key configured'
                    : server.enabled
                      ? 'Enabled — API key missing'
                      : 'Disabled'
                }
              />
            )}
            {isFirecrawlServer && (
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
                  server.enabled && firecrawlKeyConfigured
                    ? 'bg-green-500'
                    : server.enabled
                      ? 'bg-blue-400'
                      : 'bg-muted-foreground/30'
                }`}
                title={
                  server.enabled && firecrawlKeyConfigured
                    ? 'API key configured'
                    : server.enabled
                      ? 'Enabled — API key missing'
                      : 'Disabled'
                }
              />
            )}
          </div>
          <McpConnectionStatusBadge
            enabled={server.enabled}
            connected={isConnected}
            hasError={hasError}
          />
        </div>
        <button
          onClick={onToggle}
          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
            server.enabled ? 'bg-accent' : 'bg-muted'
          }`}
          aria-label={`Toggle ${server.name}`}
        >
          <span
            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow ring-0 transition duration-200 ease-in-out ${
              server.enabled ? 'translate-x-4' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span className="font-mono truncate">
          {server.transport === 'internal'
            ? isExaServer
              ? 'internal adapter · powers webResearch + mcp_exa_*'
              : 'internal adapter (in-process)'
            : server.transport === 'http' || server.transport === 'sse'
              ? (server.url ?? '—')
              : `${server.command ?? '—'} ${(server.args ?? []).join(' ')}`.trim()}
        </span>
        <div className="flex items-center gap-3 shrink-0 ml-2">
          {isExaServer && (
            <button
              onClick={() => setShowApiKey(!showApiKey)}
              className="flex items-center gap-0.5 hover:text-foreground transition-colors cursor-pointer"
              aria-expanded={showApiKey}
              aria-label={`${showApiKey ? 'Hide' : 'Show'} Exa API key settings`}
            >
              <Key className="size-3" />
              <span>{exaApiKey ? 'API key' : 'Add key'}</span>
              {showApiKey ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
          )}
          {isFirecrawlServer && (
            <button
              onClick={() => setShowFirecrawlApiKey(!showFirecrawlApiKey)}
              className="flex items-center gap-0.5 hover:text-foreground transition-colors cursor-pointer"
              aria-expanded={showFirecrawlApiKey}
              aria-label={`${showFirecrawlApiKey ? 'Hide' : 'Show'} Firecrawl API key settings`}
            >
              <Key className="size-3" />
              <span>{firecrawlKeyConfigured ? 'API key' : 'Add key'}</span>
              {showFirecrawlApiKey ? (
                <ChevronUp className="size-3" />
              ) : (
                <ChevronDown className="size-3" />
              )}
            </button>
          )}
          {(status?.toolCount !== null && status?.toolCount !== undefined) ||
          cachedTools.length > 0 ? (
            <button
              onClick={() => setShowTools(!showTools)}
              className="flex items-center gap-0.5 hover:text-foreground transition-colors cursor-pointer"
            >
              <Wrench className="size-3" />
              <span>{cachedTools.length || status?.toolCount || 0} tools</span>
              {showTools ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
            </button>
          ) : (
            <span>0 tools</span>
          )}
          <button
            onClick={() => void handleToggleLogs()}
            className="flex items-center gap-0.5 hover:text-foreground transition-colors cursor-pointer"
            aria-expanded={showLogs}
            aria-label={`${showLogs ? 'Hide' : 'Show'} event log for ${server.name}`}
          >
            <ScrollText className="size-3" />
            <span>{logs !== undefined && logs.length > 0 ? `${logs.length} logs` : 'Logs'}</span>
            {showLogs ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
          </button>
        </div>
      </div>

      {hasError && status?.lastError && (
        <button
          type="button"
          onClick={() => void openLogs()}
          className="w-full flex items-start gap-1.5 text-left text-[10px] text-destructive bg-destructive/5 rounded px-2 py-1 hover:bg-destructive/10 transition-colors cursor-pointer"
          title="Show event log"
        >
          <AlertCircle className="size-3 shrink-0 mt-0.5" />
          <span className="truncate">{status.lastError}</span>
        </button>
      )}

      {isFirecrawlServer && showFirecrawlApiKey && (
        <div className="rounded-lg border border-border/60 bg-background/40 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-border/60 bg-muted/20">
            <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Firecrawl API Key
            </span>
          </div>
          <div
            className={`p-3 transition-opacity duration-200 ${server.enabled ? '' : 'opacity-50 pointer-events-none'}`}
          >
            <McpApiKeyForm
              serverId={server.id}
              serverName="Firecrawl"
              placeholder="Enter Firecrawl API key (fc-...)"
              onSaved={() => void loadServers()}
              description={
                <>
                  <p className="text-foreground font-medium">
                    Powers Firecrawl MCP tools (search, scrape, map).
                  </p>
                  <p>
                    Stored encrypted in safe storage — never saved as plaintext in the MCP registry.
                  </p>
                </>
              }
            />
          </div>
        </div>
      )}

      {isExaServer && showApiKey && (
        <div className="rounded-lg border border-border/60 bg-background/40 overflow-hidden">
          <div className="px-3 py-1.5 border-b border-border/60 bg-muted/20">
            <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Exa API Key
            </span>
          </div>
          <div
            className={`p-3 transition-opacity duration-200 ${server.enabled ? '' : 'opacity-50 pointer-events-none'}`}
          >
            <ProviderApiKeyForm
              providerId="exa"
              providerName="Exa Search"
              placeholder="Enter Exa API key..."
              description={
                <>
                  <p className="text-foreground font-medium">
                    Powers Exa MCP tools and webResearch
                  </p>
                  <p>
                    `mcp_exa_search` / `mcp_exa_fetch` and `webResearch` use this key first, then
                    fall back to DuckDuckGo/Yahoo when disabled or missing.
                  </p>
                </>
              }
            />
          </div>
        </div>
      )}

      {showTools && (
        <div className="rounded-lg border border-border/60 bg-background/40 overflow-hidden">
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-border/60 bg-muted/20">
            <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
              Discovered Tools
            </span>
            <button
              onClick={handleRefresh}
              disabled={refreshing || !server.enabled}
              className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {refreshing ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <RefreshCw className="size-3" />
              )}
              Refresh
            </button>
          </div>
          {cachedTools.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-muted-foreground text-center">
              No tools cached. Click Refresh to discover.
            </div>
          ) : (
            <div className="max-h-40 overflow-y-auto">
              {cachedTools.map((tool) => {
                const isDisabled = disabledSet.has(tool.name)
                return (
                  <div
                    key={tool.name}
                    className="flex items-center justify-between px-3 py-1.5 hover:bg-muted/20 transition-colors"
                  >
                    <div className="min-w-0 flex-1 pr-2">
                      <span className="text-[11px] font-mono text-foreground/90 truncate block">
                        {tool.name}
                      </span>
                      {tool.description && (
                        <span className="text-[9px] text-muted-foreground truncate block">
                          {tool.description}
                        </span>
                      )}
                    </div>
                    <button
                      onClick={() => onToggleTool(tool.name, isDisabled)}
                      className={`shrink-0 text-[9px] px-1.5 py-0.5 rounded font-medium transition-colors cursor-pointer ${
                        isDisabled
                          ? 'bg-muted text-muted-foreground hover:bg-muted/80'
                          : 'bg-green-500/10 text-green-600 hover:bg-green-500/20'
                      }`}
                    >
                      {isDisabled ? 'Off' : 'On'}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {showLogs && (
        <McpLogsDrawer
          serverName={server.name}
          logs={logs}
          loading={logsLoading}
          error={logsError}
          filter={logFilter}
          onFilterChange={setLogFilter}
          copyFeedback={copyFeedback}
          logsEndRef={logsEndRef}
          onRefresh={() => void fetchLogs()}
          onCopy={async () => {
            const chronological = sortLogsChronological(logs ?? [])
            const filtered =
              logFilter === 'all'
                ? chronological
                : chronological.filter((entry) => entry.level === logFilter)
            try {
              await navigator.clipboard.writeText(formatLogsForCopy(filtered))
              setCopyFeedback(true)
              window.setTimeout(() => setCopyFeedback(false), 1500)
            } catch {
              setLogsError('Failed to copy logs to clipboard')
            }
          }}
          onClear={async () => {
            if (
              !window.confirm(`Clear all event logs for "${server.name}"? This cannot be undone.`)
            ) {
              return
            }
            const result = await onClearLogs()
            if (!result.success) {
              setLogsError(result.error ?? 'Failed to clear logs')
            }
          }}
        />
      )}

      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={() => void handleTest()}
          disabled={isTesting || !server.enabled}
          className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-medium bg-foreground/[0.04] hover:bg-foreground/[0.08] text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {isTesting ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <RefreshCw className="size-3" />
          )}
          Test
        </button>
        {!isExaServer && (
          <button
            onClick={onEdit}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-medium bg-foreground/[0.04] hover:bg-foreground/[0.08] text-foreground transition-colors cursor-pointer"
          >
            <Pencil className="size-3" />
            Edit
          </button>
        )}
        {!server.isBuiltin && (
          <button
            onClick={onRemove}
            disabled={isRemoving}
            className="flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-medium hover:bg-destructive/10 text-destructive transition-colors cursor-pointer disabled:opacity-40"
          >
            {isRemoving ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <Trash2 className="size-3" />
            )}
            Remove
          </button>
        )}
      </div>
    </div>
  )
}
