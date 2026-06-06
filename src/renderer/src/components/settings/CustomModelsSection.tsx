import { useState, useEffect } from 'react'
import { AlertCircle, Check } from 'lucide-react'

interface CustomModel {
  model_id: string
  display_name: string
  provider: string
}

interface Props {
  provider: 'opencode' | 'openrouter' | 'custom'
}

export default function CustomModelsSection({ provider }: Props): React.JSX.Element {
  const [customModels, setCustomModels] = useState<CustomModel[]>([])
  const [newModelId, setNewModelId] = useState('')
  const [newModelName, setNewModelName] = useState('')
  const [newModelProvider, setNewModelProvider] = useState('agentrouter')

  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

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
      await window.api.customModel.add(newModelId.trim(), newModelName.trim(), targetProvider)
      setNewModelId('')
      setNewModelName('')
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

  const handleRemoveCustomModel = async (modelId: string): Promise<void> => {
    try {
      await window.api.customModel.remove(modelId)
      await loadCustomModels()
      window.dispatchEvent(new Event('custom-models-updated'))
    } catch (err) {
      console.error('Failed to remove custom model:', err)
    }
  }

  // Filter models based on provider
  const filteredModels = customModels.filter((m) => {
    if (provider === 'opencode') return m.provider === 'opencode'
    if (provider === 'openrouter') return m.provider === 'openrouter'
    return m.provider !== 'opencode' && m.provider !== 'openrouter'
  })

  return (
    <div className="space-y-4 pt-2">
      <h3 className="text-xs font-semibold text-foreground">
        {provider === 'custom'
          ? 'Manage Custom Models (AgentRouter, Gemini, OpenAI)'
          : `Manage Manual ${provider === 'opencode' ? 'OpenCode' : 'OpenRouter'} Models`}
      </h3>

      <div className="space-y-3 p-3.5 rounded-xl bg-background border border-border">
        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1">
            Model ID
          </label>
          <input
            type="text"
            value={newModelId}
            onChange={(e) => setNewModelId(e.target.value)}
            placeholder={
              provider === 'opencode'
                ? 'e.g., opencode/deepseek-r1-custom'
                : provider === 'openrouter'
                  ? 'e.g., deepseek/deepseek-v4-flash:free'
                  : 'e.g., deepseek/deepseek-chat'
            }
            className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
          />
        </div>

        <div>
          <label className="block text-[10px] font-medium text-muted-foreground mb-1">
            Display Name
          </label>
          <input
            type="text"
            value={newModelName}
            onChange={(e) => setNewModelName(e.target.value)}
            placeholder={
              provider === 'opencode'
                ? 'e.g., DeepSeek R1 Custom'
                : provider === 'openrouter'
                  ? 'e.g., DeepSeek V4 Flash'
                  : 'e.g., DeepSeek Chat Custom'
            }
            className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-accent transition-colors text-xs"
          />
        </div>

        {provider === 'custom' && (
          <div>
            <label className="block text-[10px] font-medium text-muted-foreground mb-1">
              Provider
            </label>
            <select
              value={newModelProvider}
              onChange={(e) => setNewModelProvider(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground focus:outline-none focus:border-accent transition-colors text-xs"
            >
              <option value="agentrouter">AgentRouter</option>
              <option value="openai">OpenAI</option>
              <option value="gemini">Gemini</option>
            </select>
          </div>
        )}

        {error && (
          <p className="text-xs text-destructive flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" /> {error}
          </p>
        )}
        {saved && (
          <p className="text-xs text-green-500 flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" /> Model added
          </p>
        )}

        <button
          onClick={handleAddCustomModel}
          className="w-full px-3 py-1.5 rounded-lg bg-accent hover:bg-accent/80 text-accent-foreground font-medium transition-colors text-xs cursor-pointer"
        >
          Add Model
        </button>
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
                  <p className="text-xs font-medium text-foreground truncate">
                    {model.display_name}
                  </p>
                  <p className="text-[10px] text-muted-foreground truncate">{model.model_id}</p>
                  {provider === 'custom' && (
                    <p className="text-[9px] text-accent/80 uppercase font-semibold mt-0.5">
                      {model.provider}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => handleRemoveCustomModel(model.model_id)}
                  className="ml-2 px-2 py-1 rounded text-[10px] bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
