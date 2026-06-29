import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../../hooks/useStores'
import { useChatSessionStore } from '../../stores/chat-session-store'

interface Props {
  onOpen?: () => void
  compact?: boolean
}

interface Model {
  name: string
  displayName: string
  type: 'text' | 'vision' | 'unknown'
  provider?: string
  providerName?: string
  isCustom?: boolean
}

export default function ModelDropdown({ onOpen, compact }: Props): React.JSX.Element {
  const { selectedModel, availableModels, setSelectedModel, congestedModels, providers } =
    useSettings()
  const [open, setOpen] = useState(false)
  const [customModels, setCustomModels] = useState<Model[]>([])
  const ref = useRef<HTMLDivElement>(null)

  // Load custom models
  useEffect(() => {
    loadCustomModels()
  }, [])

  // Listen for custom models update event
  useEffect(() => {
    const handleUpdate = () => {
      loadCustomModels()
    }
    window.addEventListener('custom-models-updated', handleUpdate)
    return () => window.removeEventListener('custom-models-updated', handleUpdate)
  }, [])

  const loadCustomModels = async (): Promise<void> => {
    try {
      const result = await window.api.customModel.list()
      if (result.success) {
        const models = (
          result.models as Array<{ model_id: string; display_name: string; provider: string }>
        ).map((m) => ({
          name: m.model_id,
          displayName: m.display_name,
          type: 'text' as const,
          provider: m.provider,
          isCustom: true
        }))
        setCustomModels(models)
      }
    } catch (err) {
      console.error('Failed to load custom models:', err)
    }
  }

  // Group models by provider
  const groupedModels = new Map<string, Model[]>()
  availableModels.forEach((m) => {
    if ((m as any).provider === 'openrouter') {
      return // Jangan tampilkan 350+ model bawaan OpenRouter
    }
    const provider = (m as any).providerName || 'Unknown'
    if (!groupedModels.has(provider)) {
      groupedModels.set(provider, [])
    }
    groupedModels.get(provider)!.push(m)
  })

  // Filter custom models by active providers (must have an API key configured)
  const activeProviders = new Set(
    availableModels
      .filter((m) => {
        const providerId = (m as any).provider
        return providers[providerId]?.apiKey // Only include if API key exists
      })
      .map((m) => (m as any).provider)
  )
  const filteredCustomModels = customModels.filter((m) => activeProviders.has(m.provider))

  filteredCustomModels.forEach((m) => {
    const providerName = providers[m.provider || '']?.name || m.provider || 'Unknown'
    if (!groupedModels.has(providerName)) {
      groupedModels.set(providerName, [])
    }

    // Skip if the model is already in this provider group (prevents duplicates)
    const exists = groupedModels.get(providerName)!.some((am) => am.name === m.name)
    if (exists) {
      return
    }

    const match = availableModels.find((am) => am.name === m.name)
    const contextWindow = match ? (match as any).contextWindow : undefined
    const maxOutput = match ? (match as any).maxOutput : undefined

    groupedModels.get(providerName)!.push({
      ...m,
      contextWindow,
      maxOutput
    } as any)
  })

  const parseModelComposite = (compositeId: string) => {
    if (compositeId.includes(':')) {
      const parts = compositeId.split(':')
      const providerId = parts[0]
      const modelName = parts.slice(1).join(':')
      return { providerId, modelName }
    }
    return { providerId: undefined, modelName: compositeId }
  }

  const { providerId: selProviderId, modelName: selModelName } = parseModelComposite(selectedModel)

  const currentModel = [...availableModels, ...filteredCustomModels].find((m) => {
    const mProv = (m as any).provider
    if (selProviderId && mProv) {
      return mProv === selProviderId && m.name === selModelName
    }
    return m.name === selModelName
  }) ?? {
    name: selModelName,
    displayName: selModelName,
    type: 'text' as const
  }

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  // Close dropdown when settings modal is opened
  useEffect(() => {
    const handleClose = () => setOpen(false)
    window.addEventListener('settings-modal-opened', handleClose)
    return () => window.removeEventListener('settings-modal-opened', handleClose)
  }, [])

  const handleOpen = () => {
    setOpen((v) => !v)
    onOpen?.()
  }

  const handleSelect = async (model: Model) => {
    const compositeKey = model.provider ? `${model.provider}:${model.name}` : model.name
    setSelectedModel(compositeKey)
    const activeSessionId = useChatSessionStore.getState().activeSessionId
    if (activeSessionId) {
      useChatSessionStore.getState().updateSessionModel(activeSessionId, compositeKey)
      // Reset stale token usage from previous model to prevent misleading gauge display
      useChatSessionStore.getState().setLastTokenUsage(activeSessionId, null)

      try {
        const usage = await window.api.conversation.getLastModelUsage({
          sessionId: activeSessionId,
          modelId: compositeKey
        })
        if (usage) {
          useChatSessionStore.getState().setLastTokenUsage(activeSessionId, usage)
        }
      } catch (error) {
        console.error('Failed to restore previous model token usage:', error)
      }
    }
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      {/* Trigger */}
      <button
        onClick={handleOpen}
        className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-border bg-transparent text-muted-foreground text-[11px] whitespace-nowrap cursor-pointer hover:border-foreground/20 hover:text-foreground transition-colors max-w-[200px]"
      >
        {congestedModels[selectedModel] && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse flex-shrink-0"
            title={`Congested: ${congestedModels[selectedModel]?.message}`}
          />
        )}
        <span className={`font-medium text-foreground ${compact ? 'truncate' : ''}`}>
          {currentModel.displayName.replace('models/', '')}
        </span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Dropdown panel */}
      {open && (
        <div className="absolute bottom-[calc(100%+4px)] left-0 bg-panel border border-border rounded-lg p-1 min-w-[200px] max-h-[300px] overflow-y-auto z-100">
          {/* Provider models groups */}
          {Array.from(groupedModels.entries()).map(([providerName, models], idx) => (
            <div key={providerName}>
              {idx > 0 && <div className="h-px bg-border my-1" />}
              <p className="text-[10px] text-muted-foreground tracking-widest uppercase px-2 py-1">
                {providerName}
              </p>
              {models.map((model) => {
                const isSelected = selectedModel.includes(':')
                  ? selectedModel === `${model.provider}:${model.name}`
                  : selectedModel === model.name
                const cw = (model as any).contextWindow
                const mo = (model as any).maxOutput

                const formatK = (n: number) => {
                  return n >= 1000000 ? `${(n / 1000000).toFixed(0)}M` : `${Math.round(n / 1000)}K`
                }

                const contextWindowStr = cw ? formatK(cw) : ''
                const maxOutputStr = mo ? formatK(mo) : ''
                const displayLimitStr = contextWindowStr
                  ? maxOutputStr
                    ? `${contextWindowStr}·${maxOutputStr}`
                    : contextWindowStr
                  : ''

                const congestion = congestedModels[model.name]
                const isCongested = !!congestion
                const titleStr = isCongested
                  ? `Congested: ${congestion.message}`
                  : contextWindowStr
                    ? maxOutputStr
                      ? `Context: ${contextWindowStr} · Max Output: ${maxOutputStr}`
                      : `Context: ${contextWindowStr}`
                    : ''

                return (
                  <button
                    key={model.name}
                    onClick={() => handleSelect(model)}
                    className={`flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer transition-colors ${
                      isSelected ? 'bg-muted/60' : 'bg-transparent hover:bg-muted/60'
                    }`}
                    title={titleStr}
                  >
                    {isCongested && (
                      <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse shrink-0" />
                    )}
                    <span className="flex-1 text-xs text-foreground">
                      {model.displayName.replace('models/', '')}
                    </span>
                    {displayLimitStr && (
                      <span className="text-[9px] text-muted-foreground">{displayLimitStr}</span>
                    )}
                    {isSelected && (
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#4ade80"
                        strokeWidth={2.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    )}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
