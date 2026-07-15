import { useState, useEffect, useCallback, useRef } from 'react'
import {
  useMcpStore,
  type McpServerEntry,
  type McpCachedTool,
  type McpLogEntry,
  type McpLogLevel
} from '../../stores/mcp-store'
import { formatLogTime, parseLogTimestamp } from '../../lib/log-timestamp'
import { useSettingsStore } from '../../stores/settings-store'
import ProviderApiKeyForm from './ProviderApiKeyForm'
import McpApiKeyForm from './McpApiKeyForm'
import McpCatalogModal from './McpCatalogModal'
import {
  Plus,
  Plug,
  Trash2,
  Pencil,
  Loader2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  X,
  Globe,
  Server,
  ChevronDown,
  ChevronUp,
  Wrench,
  ScrollText,
  Copy,
  Key,
  Eye,
  EyeOff
} from 'lucide-react'

type LogLevelFilter = 'all' | McpLogLevel

const MAX_LOGS_PER_SERVER = 200

type ModalMode = 'add' | 'edit' | null

const MANAGED_MCP_API_KEY_SERVERS = new Set(['firecrawl'])
const FIRECRAWL_DEFAULT_URL = 'https://mcp.firecrawl.dev/v2/mcp'

function isManagedMcpApiKeyServer(serverId: string): boolean {
  return MANAGED_MCP_API_KEY_SERVERS.has(serverId)
}

export default function MCPToolsSettings(): React.JSX.Element {
  const {
    servers,
    loading,
    cachedTools,
    loadServers,
    toggleEnabled,
    testConnection,
    removeServer,
    addServer,
    updateServer,
    loadCachedTools,
    refreshTools,
    updateDisabledTools,
    loadLogs,
    clearLogs,
    serverLogs
  } = useMcpStore()

  const [modalMode, setModalMode] = useState<ModalMode>(null)
  const [showCatalog, setShowCatalog] = useState(false)
  const [editingServer, setEditingServer] = useState<McpServerEntry | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  useEffect(() => {
    loadServers()
  }, [loadServers])

  const handleToggle = useCallback(
    async (server: McpServerEntry) => {
      await toggleEnabled(server.id, !server.enabled)
    },
    [toggleEnabled]
  )

  const handleTest = useCallback(
    async (id: string) => {
      setTestingId(id)
      await testConnection(id)
      setTestingId(null)
    },
    [testConnection]
  )

  const handleRemove = useCallback(
    async (id: string) => {
      setRemovingId(id)
      await removeServer(id)
      setRemovingId(null)
    },
    [removeServer]
  )

  const handleEdit = (server: McpServerEntry) => {
    setEditingServer(server)
    setModalMode('edit')
  }

  const handleCloseModal = () => {
    setModalMode(null)
    setEditingServer(null)
  }

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-6 animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
            MCP Hub
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Manage MCP servers — connect, test, and configure built-in adapters like Exa from one
            place.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowCatalog(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:bg-accent/90 transition-colors cursor-pointer"
          >
            <Plus className="size-3.5" />
            Add from catalog
          </button>
          <button
            onClick={() => setModalMode('add')}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border bg-muted/30 text-foreground text-xs font-medium hover:bg-muted/60 transition-colors cursor-pointer"
          >
            Custom server
          </button>
        </div>
      </div>

      {/* MCP Servers from mcp_servers table */}
      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          <span className="ml-2 text-xs">Loading servers...</span>
        </div>
      ) : servers.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground space-y-3">
          <Plug className="size-8 mx-auto opacity-40" />
          <p className="text-xs">No MCP servers configured.</p>
          <div className="flex items-center justify-center gap-3">
            <button
              onClick={() => setShowCatalog(true)}
              className="text-xs text-accent hover:underline cursor-pointer"
            >
              Browse catalog
            </button>
            <span className="text-muted-foreground/40">·</span>
            <button
              onClick={() => setModalMode('add')}
              className="text-xs text-accent hover:underline cursor-pointer"
            >
              Add custom server
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {servers.map((server) => (
            <ServerCard
              key={server.id}
              server={server}
              cachedTools={cachedTools[server.id] ?? []}
              onToggle={() => handleToggle(server)}
              onTest={() => handleTest(server.id)}
              onEdit={() => handleEdit(server)}
              onRemove={() => handleRemove(server.id)}
              onLoadTools={() => loadCachedTools(server.id)}
              onRefreshTools={() => refreshTools(server.id)}
              onToggleTool={(toolName, enabled) => {
                const current = server.disabledTools ?? []
                const updated = enabled
                  ? current.filter((t) => t !== toolName)
                  : [...current, toolName]
                updateDisabledTools(server.id, updated)
              }}
              logs={serverLogs[server.id]}
              onLoadLogs={() => loadLogs(server.id)}
              onClearLogs={() => clearLogs(server.id)}
              isTesting={testingId === server.id}
              isRemoving={removingId === server.id}
            />
          ))}
        </div>
      )}

      {showCatalog && (
        <McpCatalogModal
          onClose={() => setShowCatalog(false)}
          onSuccess={() => setShowCatalog(false)}
        />
      )}

      {/* Add/Edit Modal */}
      {modalMode && (
        <McpServerModal
          mode={modalMode}
          server={editingServer}
          onClose={handleCloseModal}
          onSubmit={async (params) => {
            if (modalMode === 'edit' && editingServer) {
              const { id: _serverId, ...patch } = params
              const result = await updateServer(editingServer.id, patch)
              if (result.success) handleCloseModal()
              return result
            } else {
              const result = await addServer(params as Parameters<typeof addServer>[0])
              if (result.success) handleCloseModal()
              return result
            }
          }}
        />
      )}
    </div>
  )
}

function ServerCard({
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
}: {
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
}): React.JSX.Element {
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
      {/* Row 1: Name + Status badge + Toggle */}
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
          <StatusBadge enabled={server.enabled} connected={isConnected} hasError={hasError} />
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

      {/* Row 2: URL/Command + Tool count */}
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

      {/* Error message — click to open full event log */}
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

      {/* Firecrawl API key — inline on card like Exa */}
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

      {/* Exa API key — single place for enable toggle + credentials */}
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

      {/* Tools drawer */}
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

      {/* Logs drawer */}
      {showLogs && (
        <LogsDrawer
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

      {/* Row 3: Actions */}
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

function sortLogsChronological(logs: McpLogEntry[]): McpLogEntry[] {
  return [...logs].sort(
    (a, b) => parseLogTimestamp(a.createdAt).getTime() - parseLogTimestamp(b.createdAt).getTime()
  )
}

function formatLogsForCopy(logs: McpLogEntry[]): string {
  return logs
    .map((entry) => {
      const meta = formatLogMetadata(entry)
      return meta
        ? `${formatLogTime(entry.createdAt)} ${entry.level.toUpperCase()} ${entry.message}\n  ${meta}`
        : `${formatLogTime(entry.createdAt)} ${entry.level.toUpperCase()} ${entry.message}`
    })
    .join('\n')
}

function formatLogMetadata(entry: McpLogEntry): string | null {
  if (!entry.metadata) return null
  const parts: string[] = []
  if (typeof entry.metadata.toolName === 'string') {
    parts.push(`tool: ${entry.metadata.toolName}`)
  }
  if (typeof entry.metadata.error === 'string') {
    parts.push(`error: ${entry.metadata.error}`)
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

function LogLevelBadge({ level }: { level: McpLogLevel }): React.JSX.Element {
  const styles: Record<McpLogLevel, string> = {
    info: 'text-blue-600 dark:text-blue-400 bg-blue-500/10',
    warn: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
    error: 'text-destructive bg-destructive/10'
  }
  return (
    <span
      className={`inline-flex shrink-0 w-11 justify-center rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${styles[level]}`}
    >
      {level}
    </span>
  )
}

function LogsDrawer({
  serverName,
  logs,
  loading,
  error,
  filter,
  onFilterChange,
  copyFeedback,
  logsEndRef,
  onRefresh,
  onCopy,
  onClear
}: {
  serverName: string
  logs: McpLogEntry[] | undefined
  loading: boolean
  error: string | null
  filter: LogLevelFilter
  onFilterChange: (filter: LogLevelFilter) => void
  copyFeedback: boolean
  logsEndRef: React.RefObject<HTMLDivElement | null>
  onRefresh: () => void
  onCopy: () => void | Promise<void>
  onClear: () => void | Promise<void>
}): React.JSX.Element {
  const chronological = sortLogsChronological(logs ?? [])
  const filtered =
    filter === 'all' ? chronological : chronological.filter((entry) => entry.level === filter)
  const lastErrorId =
    filtered.length > 0
      ? [...filtered].reverse().find((entry) => entry.level === 'error')?.id
      : undefined

  return (
    <div className="rounded-lg border border-border/60 bg-background/40 overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-border/60 bg-muted/20">
        <div className="min-w-0">
          <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">
            Event Log
          </span>
          {logs !== undefined && (
            <span className="ml-2 text-[9px] text-muted-foreground/80">
              {filtered.length} of {chronological.length} · max {MAX_LOGS_PER_SERVER}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={filter}
            onChange={(e) => onFilterChange(e.target.value as LogLevelFilter)}
            className="text-[9px] px-1.5 py-0.5 rounded border border-border bg-background text-muted-foreground cursor-pointer"
            aria-label={`Filter logs for ${serverName}`}
          >
            <option value="all">All</option>
            <option value="info">Info</option>
            <option value="warn">Warn</option>
            <option value="error">Error</option>
          </select>
          <button
            onClick={onRefresh}
            disabled={loading}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Refresh logs"
          >
            {loading ? (
              <Loader2 className="size-3 animate-spin" />
            ) : (
              <RefreshCw className="size-3" />
            )}
          </button>
          <button
            onClick={() => void onCopy()}
            disabled={loading || filtered.length === 0}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Copy logs"
          >
            <Copy className="size-3" />
            {copyFeedback ? 'Copied' : 'Copy'}
          </button>
          <button
            onClick={() => void onClear()}
            disabled={loading || chronological.length === 0}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-destructive transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="Clear logs"
          >
            <Trash2 className="size-3" />
            Clear
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-1.5 text-[10px] text-destructive bg-destructive/5 border-b border-border/40">
          {error}
        </div>
      )}

      {loading && logs === undefined ? (
        <div className="flex items-center justify-center gap-2 px-3 py-4 text-[11px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading logs...
        </div>
      ) : filtered.length === 0 ? (
        <div className="px-3 py-4 text-[11px] text-muted-foreground text-center">
          {chronological.length === 0
            ? 'No events yet. Test connection or run an agent tool to generate logs.'
            : 'No log entries match this filter.'}
        </div>
      ) : (
        <div className="max-h-48 overflow-y-auto font-mono text-[10px] leading-relaxed">
          {filtered.map((entry) => {
            const metadata = formatLogMetadata(entry)
            const isLatestError = entry.id === lastErrorId
            return (
              <div
                key={entry.id}
                className={`px-3 py-1 border-b border-border/30 last:border-b-0 ${
                  entry.level === 'error'
                    ? isLatestError
                      ? 'bg-destructive/10'
                      : 'bg-destructive/5'
                    : entry.level === 'warn'
                      ? 'bg-amber-500/5'
                      : 'hover:bg-muted/15'
                }`}
              >
                <div className="flex items-start gap-2">
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatLogTime(entry.createdAt)}
                  </span>
                  <LogLevelBadge level={entry.level} />
                  <span
                    className={`min-w-0 flex-1 break-words ${
                      entry.level === 'error'
                        ? 'text-destructive'
                        : entry.level === 'warn'
                          ? 'text-amber-700 dark:text-amber-300'
                          : 'text-foreground/85'
                    }`}
                  >
                    {entry.message}
                  </span>
                </div>
                {metadata && (
                  <div className="pl-[4.75rem] pt-0.5 text-[9px] text-muted-foreground break-words">
                    └ {metadata}
                  </div>
                )}
              </div>
            )
          })}
          <div ref={logsEndRef} />
        </div>
      )}
    </div>
  )
}

function StatusBadge({
  enabled,
  connected,
  hasError
}: {
  enabled: boolean
  connected: boolean
  hasError: boolean
}): React.JSX.Element {
  if (!enabled) {
    return (
      <span className="flex items-center gap-1 text-[9px] text-muted-foreground/70">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
        Disabled
      </span>
    )
  }
  if (hasError) {
    return (
      <span className="flex items-center gap-1 text-[9px] text-destructive">
        <XCircle className="size-3" />
        Error
      </span>
    )
  }
  if (connected) {
    return (
      <span className="flex items-center gap-1 text-[9px] text-green-600">
        <CheckCircle2 className="size-3" />
        Connected
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1 text-[9px] text-muted-foreground">
      <span className="inline-block w-1.5 h-1.5 rounded-full bg-muted-foreground/50" />
      Idle
    </span>
  )
}

interface McpServerModalProps {
  mode: 'add' | 'edit'
  server: McpServerEntry | null
  onClose: () => void
  onSubmit: (params: {
    id?: string
    name: string
    description?: string
    transport: 'http' | 'stdio' | 'sse'
    url?: string
    command?: string
    args?: string[]
    headers?: Record<string, string>
    env?: Record<string, string>
    timeoutMs?: number
  }) => Promise<{ success: boolean; error?: string }>
}

function McpServerModal({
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

    const params: Record<string, unknown> = {
      name: name.trim(),
      description: description.trim() || undefined,
      transport,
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
    const result = await onSubmit(params as Parameters<typeof onSubmit>[0])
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
        {/* Header */}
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

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto">
          {/* ID + Name */}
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

          {/* Description */}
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

          {/* Transport */}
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

          {/* URL or Command */}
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

          {/* Environment */}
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

          {/* Timeout */}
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

        {/* Footer */}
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
