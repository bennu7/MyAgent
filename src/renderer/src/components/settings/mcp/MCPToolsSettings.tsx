import { useState, useEffect, useCallback } from 'react'
import { Loader2, Plug, Plus } from 'lucide-react'
import { useMcpStore, type McpServerEntry } from '@renderer/stores/mcp-store'
import McpCatalogModal from '../McpCatalogModal'
import McpServerCard from './McpServerCard'
import McpServerModal from './McpServerModal'
import type { McpModalMode } from './mcp-types'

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

  const [modalMode, setModalMode] = useState<McpModalMode>(null)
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
            <McpServerCard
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
            }

            const result = await addServer(params as Parameters<typeof addServer>[0])
            if (result.success) handleCloseModal()
            return result
          }}
        />
      )}
    </div>
  )
}
