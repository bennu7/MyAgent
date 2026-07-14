import { useState, useEffect, useCallback } from 'react'
import { Trash2, Eye, EyeOff, Zap, AlertCircle, Check, Pencil } from 'lucide-react'

interface Props {
  serverId: string
  serverName: string
  placeholder?: string
  description?: React.ReactNode
  disabled?: boolean
  onSaved?: () => void
}

function maskApiKey(key: string): string {
  if (!key || key.length <= 12) return '••••••••••••'
  return `${key.slice(0, 8)}${'•'.repeat(Math.min(key.length - 12, 20))}${key.slice(-4)}`
}

export default function McpApiKeyForm({
  serverId,
  serverName,
  placeholder,
  description,
  disabled = false,
  onSaved
}: Props): React.JSX.Element {
  const [configured, setConfigured] = useState(false)
  const [maskedKey, setMaskedKey] = useState<string | null>(null)
  const [editMode, setEditMode] = useState(false)
  const [newKey, setNewKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [testing, setTesting] = useState(false)
  const [testSuccess, setTestSuccess] = useState<boolean | null>(null)
  const [testMessage, setTestMessage] = useState('')
  const [loading, setLoading] = useState(true)

  const loadStatus = useCallback(async () => {
    setLoading(true)
    try {
      const result = await window.api.mcp.getApiKeyStatus(serverId)
      if (result.success) {
        setConfigured(result.configured)
        setMaskedKey(result.masked ?? null)
      }
    } catch {
      setConfigured(false)
      setMaskedKey(null)
    } finally {
      setLoading(false)
    }
  }, [serverId])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  const handleSave = async (): Promise<void> => {
    if (!newKey.trim()) {
      setError('API Key cannot be empty')
      return
    }
    setError('')
    try {
      const result = await window.api.mcp.setApiKey(serverId, newKey.trim())
      if (!result.success) {
        setError(result.error ?? 'Failed to save API Key')
        return
      }
      setConfigured(result.configured)
      setMaskedKey(result.masked ?? null)
      setNewKey('')
      setEditMode(false)
      setSaved(true)
      setTestSuccess(null)
      setTestMessage('')
      setTimeout(() => setSaved(false), 2000)
      onSaved?.()
    } catch {
      setError('Failed to save API Key')
    }
  }

  const handleTestKey = async (): Promise<void> => {
    if (!newKey.trim() && !configured) {
      setTestSuccess(false)
      setTestMessage('API Key is required to test.')
      return
    }

    setTesting(true)
    setTestSuccess(null)
    setTestMessage('Testing connection...')

    try {
      if (newKey.trim()) {
        const saveResult = await window.api.mcp.setApiKey(serverId, newKey.trim())
        if (!saveResult.success) {
          setTesting(false)
          setTestSuccess(false)
          setTestMessage(saveResult.error ?? 'Failed to save API key before test.')
          return
        }
        setConfigured(saveResult.configured)
        setMaskedKey(saveResult.masked ?? null)
        setNewKey('')
        setEditMode(false)
        onSaved?.()
      }

      const result = await window.api.mcp.testConnection(serverId)
      setTesting(false)
      setTestSuccess(result.success)
      setTestMessage(
        result.success
          ? `Connected — ${result.tools?.length ?? result.status.toolCount ?? 0} tool(s) discovered`
          : (result.error ?? 'Connection failed. Please check your API key.')
      )
    } catch (err: unknown) {
      setTesting(false)
      setTestSuccess(false)
      setTestMessage(
        err instanceof Error ? err.message : 'Connection failed. Please check your API key.'
      )
    }
  }

  const handleDeleteKey = async (): Promise<void> => {
    try {
      const result = await window.api.mcp.setApiKey(serverId, '')
      if (!result.success) {
        setError(result.error ?? 'Failed to delete API Key')
        return
      }
      setConfigured(false)
      setMaskedKey(null)
      setNewKey('')
      setEditMode(false)
      setTestSuccess(null)
      setTestMessage('')
      setError('')
      onSaved?.()
    } catch {
      setError('Failed to delete API Key')
    }
  }

  const handleCancelEdit = (): void => {
    setNewKey('')
    setError('')
    setEditMode(false)
  }

  if (loading) {
    return (
      <div className="p-3 text-xs text-muted-foreground animate-pulse">
        Loading API key status...
      </div>
    )
  }

  return (
    <div className={`space-y-4 ${disabled ? 'opacity-50 pointer-events-none' : ''}`}>
      <div className="p-4 rounded-2xl bg-background border border-border flex items-center justify-between">
        <div className="space-y-1">
          <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wider">
            Connection Status
          </span>
          {testSuccess === true ? (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-green-500" />
              <p className="text-xs font-medium text-foreground">Connected (verified)</p>
            </div>
          ) : testSuccess === false ? (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-red-500" />
              <p className="text-xs font-medium text-destructive">Connection failed</p>
            </div>
          ) : configured ? (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-green-500" />
              <p className="text-xs font-medium text-foreground">API key configured</p>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-muted-foreground/30" />
              <p className="text-xs text-muted-foreground">Not configured</p>
            </div>
          )}
        </div>
        {configured && (
          <button
            onClick={() => void handleDeleteKey()}
            className="px-3 py-1.5 rounded-lg bg-destructive/10 text-destructive hover:bg-destructive/20 text-xs font-medium transition-all duration-150 active:scale-[0.98] cursor-pointer flex items-center gap-1.5"
          >
            <Trash2 strokeWidth={1.5} className="w-3.5 h-3.5" />
            Delete Key
          </button>
        )}
      </div>

      <div className="space-y-2">
        <label className="block text-[11px] font-medium text-muted-foreground">
          {serverName} API Key
        </label>

        {configured && !editMode ? (
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                readOnly
                value={showKey && maskedKey ? maskedKey : maskApiKey(maskedKey ?? 'configured')}
                className="w-full px-3 py-2 pr-10 rounded-lg bg-muted/30 border border-border text-foreground focus:outline-none text-xs font-mono cursor-default select-all"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                aria-label={showKey ? 'Hide API key' : 'Reveal API key'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
              >
                {showKey ? (
                  <EyeOff strokeWidth={1.5} className="w-4 h-4" />
                ) : (
                  <Eye strokeWidth={1.5} className="w-4 h-4" />
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditMode(true)
                setShowKey(false)
              }}
              className="shrink-0 px-3 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-all duration-150 active:scale-[0.98] text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Pencil strokeWidth={1.5} className="w-3.5 h-3.5" />
              Change
            </button>
          </div>
        ) : (
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void handleSave()}
              placeholder={placeholder || `Enter ${serverName} API key...`}
              className="w-full px-3 py-2 pr-10 rounded-lg bg-background border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors text-xs font-mono"
              autoFocus={editMode}
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
            >
              {showKey ? (
                <EyeOff strokeWidth={1.5} className="w-4 h-4" />
              ) : (
                <Eye strokeWidth={1.5} className="w-4 h-4" />
              )}
            </button>
          </div>
        )}
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => void handleTestKey()}
          disabled={testing || (!newKey.trim() && !configured)}
          className="flex-1 px-4 py-2 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-medium transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
        >
          {testing ? (
            <span className="w-3.5 h-3.5 rounded-full border-2 border-foreground border-t-transparent animate-spin" />
          ) : (
            <Zap strokeWidth={1.5} className="w-3.5 h-3.5" />
          )}
          Test
        </button>

        {(!configured || editMode) && (
          <button
            onClick={() => void handleSave()}
            disabled={!newKey.trim()}
            className="flex-1 px-4 py-2 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Save Key
          </button>
        )}

        {editMode && (
          <button
            onClick={handleCancelEdit}
            className="px-4 py-2 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
          >
            Cancel
          </button>
        )}
      </div>

      {error && (
        <p className="text-xs text-destructive flex items-center gap-1.5">
          <AlertCircle strokeWidth={1.5} className="w-3.5 h-3.5" /> {error}
        </p>
      )}
      {saved && (
        <p className="text-xs text-green-500 flex items-center gap-1.5">
          <Check strokeWidth={1.5} className="w-3.5 h-3.5" /> API Key saved successfully
        </p>
      )}
      {testSuccess !== null && (
        <p
          className={`text-xs flex items-center gap-1.5 ${testSuccess ? 'text-green-500' : 'text-destructive'}`}
        >
          {testSuccess ? (
            <Check strokeWidth={1.5} className="w-3.5 h-3.5" />
          ) : (
            <AlertCircle strokeWidth={1.5} className="w-3.5 h-3.5" />
          )}
          {testMessage}
        </p>
      )}

      {description && (
        <div className="rounded-2xl border border-border bg-background p-3 text-xs text-muted-foreground space-y-1">
          {description}
        </div>
      )}
    </div>
  )
}
