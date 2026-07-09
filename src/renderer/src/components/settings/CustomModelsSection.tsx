import { useState, useEffect } from 'react'
import { AlertCircle, Check } from 'lucide-react'
import { useSettings } from '../../hooks/useStores'
import CustomModelFields from './CustomModelFields'

interface CustomModel {
  model_id: string
  display_name: string
  host: string
  capabilities?: string // JSON string array, e.g. '["vision"]'
  context_window?: number
  max_output?: number
}

interface Props {
  provider: 'opencode' | 'openrouter' | 'agentrouter' | 'custom'
}

/** Hosts that get their own dedicated tab and are excluded from the "custom" bucket. */
const DEDICATED_HOSTS = ['opencode', 'openrouter', 'agentrouter']

const PROVIDER_DISPLAY_NAMES: Record<string, string> = {
  opencode: 'OpenCode',
  openrouter: 'OpenRouter',
  agentrouter: 'AgentRouter'
}

const MODEL_ID_PLACEHOLDERS: Record<string, string> = {
  opencode: 'e.g., opencode/deepseek-r1-custom',
  openrouter: 'e.g., deepseek/deepseek-v4-flash:free',
  agentrouter: 'e.g., glm-5.2, claude-opus-4-8'
}

const DISPLAY_NAME_PLACEHOLDERS: Record<string, string> = {
  opencode: 'e.g., DeepSeek R1 Custom',
  openrouter: 'e.g., DeepSeek V4 Flash',
  agentrouter: 'e.g., GLM 5.2'
}

export default function CustomModelsSection({ provider }: Props): React.JSX.Element {
  const { providers } = useSettings()
  const [customModels, setCustomModels] = useState<CustomModel[]>([])
  const [newModelId, setNewModelId] = useState('')
  const [newModelName, setNewModelName] = useState('')
  const [newModelProvider, setNewModelProvider] = useState('agentrouter')
  const [supportVision, setSupportVision] = useState(false)
  const [contextWindow, setContextWindow] = useState(128000)
  const [maxOutput, setMaxOutput] = useState(8000)
  const [editingModelId, setEditingModelId] = useState<string | null>(null)

  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  const customProviderIds = Object.keys(providers).filter(
    (id) =>
      ![
        'gemini',
        'openai',
        'openrouter',
        'agentrouter',
        'opencode',
        'exa',
        'context7',
        'custom'
      ].includes(id)
  )

  useEffect(() => {
    loadCustomModels()
  }, [])

  const loadCustomModels = async (): Promise<void> => {
    try {
      const result = await window.api.customModel.list()
      if (result.success) {
        setCustomModels(result.models as CustomModel[])
      }
    } catch (err) {
      console.error('Failed to load custom models:', err)
    }
  }

  const handleAddCustomModel = async (): Promise<void> => {
    if (!newModelId.trim() || !newModelName.trim()) {
      setError('Model ID and display name cannot be empty')
      return
    }
    setError('')

    const targetProvider = provider === 'custom' ? newModelProvider : provider

    try {
      await window.api.customModel.add({
        modelId: newModelId.trim(),
        displayName: newModelName.trim(),
        host: targetProvider,
        capabilities: supportVision ? ['vision'] : [],
        contextWindow,
        maxOutput
      })
      setNewModelId('')
      setNewModelName('')
      setSupportVision(false)
      setContextWindow(128000)
      setMaxOutput(8000)
      if (provider === 'custom') {
        setNewModelProvider('agentrouter')
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      await loadCustomModels()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to add model')
    }
  }

  const handleStartEdit = (model: CustomModel): void => {
    setEditingModelId(model.model_id)
    setNewModelId(model.model_id)
    setNewModelName(model.display_name)
    setNewModelProvider(model.host)
    setContextWindow(model.context_window || 128000)
    setMaxOutput(model.max_output || 8000)
    try {
      const caps = JSON.parse(model.capabilities || '[]')
      setSupportVision(Array.isArray(caps) && caps.includes('vision'))
    } catch {
      setSupportVision(false)
    }
    setError('')
    setSaved(false)
  }

  const handleCancelEdit = (): void => {
    setEditingModelId(null)
    setNewModelId('')
    setNewModelName('')
    setSupportVision(false)
    setContextWindow(128000)
    setMaxOutput(8000)
    if (provider === 'custom') {
      setNewModelProvider('agentrouter')
    }
    setError('')
  }

  const handleUpdateCustomModel = async (): Promise<void> => {
    if (!newModelName.trim()) {
      setError('Display name cannot be empty')
      return
    }
    setError('')

    try {
      await window.api.customModel.update({
        modelId: editingModelId!,
        displayName: newModelName.trim(),
        capabilities: supportVision ? ['vision'] : [],
        contextWindow,
        maxOutput
      })
      setEditingModelId(null)
      setNewModelId('')
      setNewModelName('')
      setSupportVision(false)
      setContextWindow(128000)
      setMaxOutput(8000)
      if (provider === 'custom') {
        setNewModelProvider('agentrouter')
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
      await loadCustomModels()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update model')
    }
  }

  const handleRemoveCustomModel = async (modelId: string): Promise<void> => {
    try {
      await window.api.customModel.remove(modelId)
      await loadCustomModels()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      console.error('Failed to remove custom model:', err)
    }
  }

  // Filter models based on host
  const filteredModels = customModels.filter((m) => {
    if (provider === 'custom') return !DEDICATED_HOSTS.includes(m.host)
    return m.host === provider
  })

  return (
    <div className="space-y-4 pt-2">
      <h3 className="text-xs font-semibold text-foreground">
        {provider === 'custom'
          ? 'Manage Manual Models (Gemini, OpenAI, Custom Providers)'
          : `Manage Manual ${PROVIDER_DISPLAY_NAMES[provider]} Models`}
      </h3>

      <div className="space-y-3 p-3.5 rounded-2xl bg-background border border-border">
        <CustomModelFields
          layout="stacked"
          value={{
            modelId: newModelId,
            displayName: newModelName,
            contextWindow,
            maxOutput,
            supportVision
          }}
          onChange={(patch) => {
            if (patch.modelId !== undefined) setNewModelId(patch.modelId)
            if (patch.displayName !== undefined) setNewModelName(patch.displayName)
            if (patch.contextWindow !== undefined) setContextWindow(patch.contextWindow)
            if (patch.maxOutput !== undefined) setMaxOutput(patch.maxOutput)
            if (patch.supportVision !== undefined) setSupportVision(patch.supportVision)
          }}
          modelIdDisabled={editingModelId !== null}
          modelIdPlaceholder={
            provider === 'custom' ? 'e.g., deepseek/deepseek-chat' : MODEL_ID_PLACEHOLDERS[provider]
          }
          displayNamePlaceholder={
            provider === 'custom'
              ? 'e.g., DeepSeek Chat Custom'
              : DISPLAY_NAME_PLACEHOLDERS[provider]
          }
        />

        {provider === 'custom' && (
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Provider
            </label>
            <select
              value={newModelProvider}
              onChange={(e) => setNewModelProvider(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs"
            >
              <option value="agentrouter">AgentRouter</option>
              <option value="openai">OpenAI</option>
              <option value="gemini">Gemini</option>
              {customProviderIds.map((id) => (
                <option key={id} value={id}>
                  {providers[id]?.name || id}
                </option>
              ))}
            </select>
          </div>
        )}

        {error && (
          <p className="text-xs text-destructive flex items-center gap-1.5">
            <AlertCircle strokeWidth={1.5} className="w-3.5 h-3.5" /> {error}
          </p>
        )}
        {saved && (
          <p className="text-xs text-green-500 flex items-center gap-1.5">
            <Check strokeWidth={1.5} className="w-3.5 h-3.5" />{' '}
            {editingModelId ? 'Model updated' : 'Model added'}
          </p>
        )}

        {editingModelId ? (
          <div className="flex gap-2">
            <button
              onClick={handleUpdateCustomModel}
              className="flex-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
            >
              Update Model
            </button>
            <button
              onClick={handleCancelEdit}
              className="px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground font-medium border border-border transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={handleAddCustomModel}
            className="w-full px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-all duration-150 active:scale-[0.98] text-xs cursor-pointer"
          >
            Add Model
          </button>
        )}
      </div>

      {/* Models List */}
      {filteredModels.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-border">
          <p className="text-[11px] font-medium text-muted-foreground">Registered Models:</p>
          <div className="grid grid-cols-1 gap-2">
            {filteredModels.map((model) => (
              <div
                key={model.model_id}
                className="flex items-center justify-between p-2.5 rounded-lg bg-background border border-border"
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                    <p className="text-xs font-medium text-foreground truncate">
                      {model.display_name}
                    </p>
                    {(() => {
                      try {
                        const caps = JSON.parse(model.capabilities || '[]')
                        if (Array.isArray(caps) && caps.includes('vision')) {
                          return (
                            <span className="inline-block bg-accent/15 text-accent text-[9px] font-semibold px-1.5 py-0.5 rounded">
                              Vision
                            </span>
                          )
                        }
                      } catch {
                        // ignore
                      }
                      return null
                    })()}
                  </div>
                  <p className="text-[10px] text-muted-foreground truncate">{model.model_id}</p>
                  <p className="text-[9px] text-muted-foreground mt-0.5">
                    Context: {(model.context_window || 128000).toLocaleString()} tokens · Output:{' '}
                    {(model.max_output || 8000).toLocaleString()} tokens
                  </p>
                  {provider === 'custom' && (
                    <p className="text-[9px] text-accent/80 uppercase font-semibold mt-0.5">
                      {model.host}
                    </p>
                  )}
                </div>
                <div className="ml-2 flex items-center gap-1.5 flex-shrink-0">
                  <button
                    onClick={() => handleStartEdit(model)}
                    className="px-2 py-1 rounded text-[10px] bg-accent/10 text-accent hover:bg-accent/20 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => handleRemoveCustomModel(model.model_id)}
                    className="px-2 py-1 rounded text-[10px] bg-destructive/10 text-destructive hover:bg-destructive/20 transition-all duration-150 active:scale-[0.98] cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
