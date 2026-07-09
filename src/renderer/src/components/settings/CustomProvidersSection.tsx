import { useState, useEffect } from 'react'
import { AlertCircle, Check, Trash2, Pencil, Eye, EyeOff, Zap, Plus } from 'lucide-react'
import { useSettings } from '../../hooks/useStores'
import CustomModelFields from './CustomModelFields'

interface CustomProviderRow {
  id: string
  name: string
  base_url: string
  created_at: string
}

interface ModelItem {
  modelId: string
  displayName: string
  capabilities: string[]
  contextWindow: number
  maxOutput: number
}

const generateSlug = (name: string): string => {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

export default function CustomProvidersSection(): React.JSX.Element {
  const { providers, setProviderApiKey } = useSettings()
  const [customProviders, setCustomProviders] = useState<CustomProviderRow[]>([])

  // Form states for Provider
  const [newName, setNewName] = useState('')
  const [newBaseUrl, setNewBaseUrl] = useState('')
  const [newApiKey, setNewApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)

  // Models list state inside this provider
  const [models, setModels] = useState<ModelItem[]>([])

  // Temp states for adding/editing a model in the list
  const [tempModelId, setTempModelId] = useState('')
  const [tempDisplayName, setTempDisplayName] = useState('')
  const [tempSupportVision, setTempSupportVision] = useState(false)
  const [tempContextWindow, setTempContextWindow] = useState(128000)
  const [tempMaxOutput, setTempMaxOutput] = useState(8000)
  // Index into `models` currently being edited via the sub-form, or null when adding new
  const [editingModelIndex, setEditingModelIndex] = useState<number | null>(null)

  // Feedback states
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)

  useEffect(() => {
    loadCustomProviders()
  }, [])

  const loadCustomProviders = async (): Promise<void> => {
    try {
      const result = await window.api.customProvider.list()
      if (result.success) {
        setCustomProviders(result.providers)
      }
    } catch (err) {
      console.error('Failed to load custom providers:', err)
    }
  }

  const resetForm = (): void => {
    setNewName('')
    setNewBaseUrl('')
    setNewApiKey('')
    setShowKey(false)
    setEditingId(null)
    setModels([])
    setTempModelId('')
    setTempDisplayName('')
    setTempSupportVision(false)
    setTempContextWindow(128000)
    setTempMaxOutput(8000)
    setEditingModelIndex(null)
    setError('')
    setSaved(false)
    setTestResult(null)
  }

  const resetModelSubForm = (): void => {
    setTempModelId('')
    setTempDisplayName('')
    setTempSupportVision(false)
    setTempContextWindow(128000)
    setTempMaxOutput(8000)
    setEditingModelIndex(null)
  }

  const handleAddModel = (): void => {
    const mId = tempModelId.trim()
    if (!mId) {
      setError('Model ID is required to add a model')
      return
    }
    const duplicateIndex = models.findIndex((m) => m.modelId.toLowerCase() === mId.toLowerCase())
    if (duplicateIndex !== -1 && duplicateIndex !== editingModelIndex) {
      setError(`Model with ID "${mId}" has already been added to the list`)
      return
    }

    const updatedModel: ModelItem = {
      modelId: mId,
      displayName: tempDisplayName.trim() || mId,
      capabilities: tempSupportVision ? ['vision'] : [],
      contextWindow: tempContextWindow > 0 ? tempContextWindow : 128000,
      maxOutput: tempMaxOutput > 0 ? tempMaxOutput : 8000
    }

    if (editingModelIndex !== null) {
      setModels(models.map((m, i) => (i === editingModelIndex ? updatedModel : m)))
    } else {
      setModels([...models, updatedModel])
    }

    resetModelSubForm()
    setError('')
  }

  const handleEditModelInList = (index: number): void => {
    const model = models[index]
    if (!model) return
    setEditingModelIndex(index)
    setTempModelId(model.modelId)
    setTempDisplayName(model.displayName)
    setTempSupportVision(model.capabilities.includes('vision'))
    setTempContextWindow(model.contextWindow)
    setTempMaxOutput(model.maxOutput)
    setError('')
  }

  const handleRemoveModelFromList = (modelIdToRemove: string): void => {
    const removedIndex = models.findIndex((m) => m.modelId === modelIdToRemove)
    setModels(models.filter((m) => m.modelId !== modelIdToRemove))
    if (editingModelIndex !== null && removedIndex === editingModelIndex) {
      resetModelSubForm()
    }
  }

  /**
   * Folds any in-progress sub-form draft into `list` before submitting/testing the
   * provider, so users don't lose a model they typed but forgot to click "Add
   * Model"/"Update Model" for. Respects an active edit (replaces at its index)
   * instead of appending a duplicate.
   */
  const mergeTempModelDraft = (list: ModelItem[]): ModelItem[] => {
    const mId = tempModelId.trim()
    if (!mId) return list

    const draft: ModelItem = {
      modelId: mId,
      displayName: tempDisplayName.trim() || mId,
      capabilities: tempSupportVision ? ['vision'] : [],
      contextWindow: tempContextWindow > 0 ? tempContextWindow : 128000,
      maxOutput: tempMaxOutput > 0 ? tempMaxOutput : 8000
    }

    if (editingModelIndex !== null) {
      return list.map((m, i) => (i === editingModelIndex ? draft : m))
    }
    const exists = list.some((m) => m.modelId.toLowerCase() === mId.toLowerCase())
    return exists ? list : [...list, draft]
  }

  const handleAdd = async (): Promise<void> => {
    if (!newName.trim() || !newBaseUrl.trim() || !newApiKey.trim()) {
      setError('All fields (Name, Base URL, API Key) are required')
      return
    }

    const activeModels = mergeTempModelDraft(models)

    if (activeModels.length === 0) {
      setError('Please add at least one model for this provider')
      return
    }
    setError('')

    const generatedId = generateSlug(newName)
    if (!generatedId) {
      setError('Provider name must contain valid letters or numbers')
      return
    }

    try {
      const result = await window.api.customProvider.add({
        id: generatedId,
        name: newName.trim(),
        baseUrl: newBaseUrl.trim(),
        models: activeModels
      })

      if (result.success) {
        await setProviderApiKey(result.provider.id, newApiKey.trim())
      }

      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      resetForm()
      await loadCustomProviders()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add provider')
    }
  }

  const handleStartEdit = async (provider: CustomProviderRow): Promise<void> => {
    setEditingId(provider.id)
    setNewName(provider.name)
    setNewBaseUrl(provider.base_url)
    const key = providers[provider.id]?.apiKey || ''
    setNewApiKey(key)
    setShowKey(false)
    setError('')
    setSaved(false)
    setTestResult(null)

    // Load existing models from DB for this provider
    try {
      const result = await window.api.customModel.list()
      if (result.success) {
        const providerModels = (result.models as any[])
          .filter((m) => m.host === provider.id)
          .map((m) => ({
            modelId: m.model_id,
            displayName: m.display_name,
            capabilities: JSON.parse(m.capabilities || '[]'),
            contextWindow: m.context_window || 128000,
            maxOutput: m.max_output || 8000
          }))
        setModels(providerModels)
      }
    } catch (err) {
      console.error('Failed to load custom models for provider:', err)
    }
  }

  const handleUpdate = async (): Promise<void> => {
    if (!newName.trim() || !newBaseUrl.trim() || !newApiKey.trim()) {
      setError('All fields (Name, Base URL, API Key) are required')
      return
    }

    const activeModels = mergeTempModelDraft(models)

    if (activeModels.length === 0) {
      setError('Please add at least one model for this provider')
      return
    }
    setError('')

    try {
      const result = await window.api.customProvider.update({
        id: editingId!,
        name: newName.trim(),
        baseUrl: newBaseUrl.trim(),
        models: activeModels
      })

      if (result.success) {
        await setProviderApiKey(editingId!, newApiKey.trim())
      }

      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      resetForm()
      await loadCustomProviders()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update provider')
    }
  }

  const handleRemove = async (id: string): Promise<void> => {
    try {
      await window.api.customProvider.remove(id)
      await loadCustomProviders()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      console.error('Failed to remove custom provider:', err)
    }
  }

  const handleTestKey = async (): Promise<void> => {
    if (!newName.trim()) {
      setTestResult({ success: false, message: 'Provider Name is required to test connection.' })
      return
    }
    if (!newBaseUrl.trim()) {
      setTestResult({ success: false, message: 'Base URL is required to test connection.' })
      return
    }
    if (!newApiKey.trim()) {
      setTestResult({ success: false, message: 'API Key is required to test.' })
      return
    }

    const activeModels = mergeTempModelDraft(models)
    if (tempModelId.trim() && activeModels !== models) {
      setModels(activeModels)
      resetModelSubForm()
    }

    if (activeModels.length === 0) {
      setTestResult({ success: false, message: 'Please add at least one model before testing.' })
      return
    }

    setTesting(true)
    setTestResult(null)
    try {
      const providerIdToTest = editingId || generateSlug(newName)
      const result = await window.api.settings.testApiKey(
        providerIdToTest,
        newApiKey.trim(),
        newBaseUrl.trim(),
        activeModels
      )
      setTestResult(result)
    } catch (err: unknown) {
      setTestResult({
        success: false,
        message: err instanceof Error ? err.message : 'Connection failed.'
      })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="space-y-4 pt-2">
      {customProviders.length > 0 && (
        <div className="space-y-2">
          <p className="text-[11px] font-medium text-muted-foreground">Registered Providers:</p>
          <div className="grid grid-cols-1 gap-2">
            {customProviders.map((provider) => {
              const isConfigured = !!providers[provider.id]?.apiKey
              return (
                <div
                  key={provider.id}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-background border border-border"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: isConfigured ? '#22c55e' : '#71717a' }}
                      />
                      <p className="text-xs font-medium text-foreground truncate">
                        {provider.name}
                      </p>
                    </div>
                    <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                      {provider.id} — {provider.base_url}
                    </p>
                  </div>
                  <div className="ml-2 flex items-center gap-1.5 flex-shrink-0">
                    <button
                      onClick={() => handleStartEdit(provider)}
                      aria-label={`Edit ${provider.name}`}
                      className="px-2 py-1 rounded text-[10px] bg-accent/10 text-accent hover:bg-accent/20 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                    >
                      <Pencil strokeWidth={1.5} className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => handleRemove(provider.id)}
                      aria-label={`Delete ${provider.name}`}
                      className="px-2 py-1 rounded text-[10px] bg-destructive/10 text-destructive hover:bg-destructive/20 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                    >
                      <Trash2 strokeWidth={1.5} className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="pt-2 border-t border-border" />

      <h3 className="text-xs font-semibold text-foreground">
        Custom Providers (OpenAI-Compatible)
      </h3>
      <p className="text-[10px] text-muted-foreground">
        Daftarkan endpoint chat completion yang kompatibel dengan format OpenAI (seperti Groq,
        Together, Ollama, LM Studio, DeepSeek, dll.).
      </p>

      <div className="space-y-3.5 p-4 rounded-2xl bg-background border border-border">
        {/* Row 1: Name & Base URL */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Name Provider <span className="text-destructive">*</span>
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Groq, Ollama Local"
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs"
            />
          </div>

          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Base URL <span className="text-destructive">*</span>
            </label>
            <input
              type="text"
              value={newBaseUrl}
              onChange={(e) => setNewBaseUrl(e.target.value)}
              placeholder="e.g., https://api.groq.com/openai/v1"
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs"
            />
          </div>
        </div>

        {/* Row 2: API Key */}
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1">
            API Key <span className="text-destructive">*</span>
          </label>
          <div className="relative">
            <input
              type={showKey ? 'text' : 'password'}
              value={newApiKey}
              onChange={(e) => setNewApiKey(e.target.value)}
              placeholder="Enter API key (use 'ollama' or 'no-key' for local servers)..."
              className="w-full px-3 py-2 pr-10 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
              title={showKey ? 'Hide' : 'Show'}
            >
              {showKey ? (
                <EyeOff strokeWidth={1.5} className="w-3.5 h-3.5" />
              ) : (
                <Eye strokeWidth={1.5} className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Row 3: Models Input Sub-Form */}
        <div className="pt-3 border-t border-border/60">
          <label className="block text-[10px] font-semibold text-foreground mb-2">
            Models Config
          </label>

          <div className="bg-muted/40 p-3 rounded-lg border border-border/50 space-y-3 mb-3">
            <CustomModelFields
              layout="compact"
              value={{
                modelId: tempModelId,
                displayName: tempDisplayName,
                contextWindow: tempContextWindow,
                maxOutput: tempMaxOutput,
                supportVision: tempSupportVision
              }}
              onChange={(patch) => {
                if (patch.modelId !== undefined) setTempModelId(patch.modelId)
                if (patch.displayName !== undefined) setTempDisplayName(patch.displayName)
                if (patch.contextWindow !== undefined) setTempContextWindow(patch.contextWindow)
                if (patch.maxOutput !== undefined) setTempMaxOutput(patch.maxOutput)
                if (patch.supportVision !== undefined) setTempSupportVision(patch.supportVision)
              }}
            />

            <div className="flex justify-end items-center gap-2 pt-1">
              {editingModelIndex !== null && (
                <button
                  type="button"
                  onClick={resetModelSubForm}
                  className="px-2.5 py-1 rounded bg-muted hover:bg-muted/80 text-muted-foreground font-medium transition-all duration-150 active:scale-[0.98] text-[10px] cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={handleAddModel}
                className="px-2.5 py-1 rounded bg-accent/15 hover:bg-accent/25 text-accent font-semibold transition-all duration-150 active:scale-[0.98] text-[10px] cursor-pointer flex items-center gap-1"
              >
                {editingModelIndex !== null ? (
                  <>
                    <Pencil strokeWidth={1.5} className="w-3 h-3" /> Update Model
                  </>
                ) : (
                  <>
                    <Plus strokeWidth={1.5} className="w-3 h-3" /> Add Model
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Local models list preview */}
          {models.length > 0 ? (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {models.map((m, index) => (
                <div
                  key={m.modelId}
                  className={`flex items-center justify-between p-2 rounded-lg border text-xs ${
                    editingModelIndex === index
                      ? 'bg-accent/10 border-accent/40'
                      : 'bg-muted/60 border-border/80'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <span className="font-semibold text-foreground truncate">{m.displayName}</span>
                    <span className="text-[10px] text-muted-foreground truncate font-mono">
                      ({m.modelId})
                    </span>
                    {m.capabilities.includes('vision') && (
                      <span className="text-[8px] bg-accent/20 text-accent-foreground px-1.5 py-0.5 rounded-full font-medium shrink-0">
                        Vision
                      </span>
                    )}
                    <span className="text-[9px] text-muted-foreground font-mono shrink-0">
                      Context: {m.contextWindow.toLocaleString()} · Output:{' '}
                      {m.maxOutput.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleEditModelInList(index)}
                      aria-label={`Edit ${m.displayName}`}
                      className="text-accent hover:text-accent/80 p-1 rounded hover:bg-accent/10 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                    >
                      <Pencil strokeWidth={1.5} className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveModelFromList(m.modelId)}
                      aria-label={`Remove ${m.displayName} from list`}
                      className="text-destructive hover:text-destructive/80 p-1 rounded hover:bg-destructive/10 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                    >
                      <Trash2 strokeWidth={1.5} className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div
              className="flex flex-col items-center justify-center gap-1.5 py-4 px-3 rounded-lg bg-muted/20 border border-dashed border-border/50 text-center"
              role="status"
            >
              <Plus
                strokeWidth={1.5}
                className="w-5 h-5 text-muted-foreground/50"
                aria-hidden="true"
              />
              <p className="text-[11px] font-medium text-foreground">No models yet</p>
              <p className="text-[10px] text-muted-foreground">
                Add at least one model above to enable this provider.
              </p>
            </div>
          )}
        </div>

        {/* Feedback messages */}
        {error && (
          <p className="text-xs text-destructive flex items-center gap-1.5">
            <AlertCircle strokeWidth={1.5} className="w-3.5 h-3.5" /> {error}
          </p>
        )}
        {saved && (
          <p className="text-xs text-green-500 flex items-center gap-1.5">
            <Check strokeWidth={1.5} className="w-3.5 h-3.5" />{' '}
            {editingId ? 'Provider updated' : 'Provider added'}
          </p>
        )}
        {testResult && (
          <p
            className={`text-xs flex items-center gap-1.5 ${
              testResult.success ? 'text-green-500' : 'text-destructive'
            }`}
          >
            {testResult.success ? (
              <Check strokeWidth={1.5} className="w-3.5 h-3.5" />
            ) : (
              <AlertCircle strokeWidth={1.5} className="w-3.5 h-3.5" />
            )}
            {testResult.message}
          </p>
        )}

        {/* Action Buttons */}
        <div className="flex gap-2 pt-1">
          {editingId ? (
            <>
              <button
                onClick={handleUpdate}
                className="flex-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
              >
                Update Provider
              </button>
              <button
                onClick={resetForm}
                className="px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-medium border border-border transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              onClick={handleAdd}
              className="flex-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
            >
              Add Provider
            </button>
          )}
          <button
            onClick={handleTestKey}
            disabled={testing}
            className="px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-medium border border-border transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
          >
            {testing ? (
              <span className="w-3 h-3 rounded-full border-2 border-foreground border-t-transparent animate-spin" />
            ) : (
              <Zap strokeWidth={1.5} className="w-3 h-3" />
            )}
            Test Connection
          </button>
        </div>
      </div>
    </div>
  )
}
