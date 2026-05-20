import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../../hooks/useStores'

interface Props {
  onOpen?: () => void
}

interface Model {
  name: string
  displayName: string
  type: 'text' | 'vision' | 'unknown'
  isCustom?: boolean
}

export default function ModelDropdown({ onOpen }: Props): React.JSX.Element {
  const { selectedModel, availableModels, setSelectedModel } = useSettings()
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
        const models = (result.models as Array<{ model_id: string; display_name: string }>).map(
          (m) => ({
            name: m.model_id,
            displayName: m.display_name,
            type: 'text' as const,
            isCustom: true
          })
        )
        setCustomModels(models)
      }
    } catch (err) {
      console.error('Failed to load custom models:', err)
    }
  }

  // Merge auto-fetched + custom models
  const allModels = [...availableModels, ...customModels]

  const currentModel = allModels.find((m) => m.name === selectedModel) ??
    allModels[0] ?? {
      name: selectedModel,
      displayName: selectedModel,
      type: 'text' as const
    }

  const textModels = allModels.filter((m) => m.type === 'text')
  const visionModels = allModels.filter((m) => m.type === 'vision')
  const customModelsList = allModels.filter((m) => (m as Model).isCustom)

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

  const handleOpen = () => {
    setOpen((v) => !v)
    onOpen?.()
  }

  const handleSelect = (modelName: string) => {
    setSelectedModel(modelName)
    setOpen(false)
  }

  return (
    <div ref={ref} className="relative">
      {/* Trigger */}
      <button
        onClick={handleOpen}
        className="flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-zinc-800 bg-transparent text-zinc-400 text-[11px] whitespace-nowrap cursor-pointer hover:border-zinc-700 hover:text-zinc-300 transition-colors"
      >
        <span className="font-medium text-zinc-200">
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
        <div className="absolute bottom-[calc(100%+4px)] left-0 bg-zinc-900 border border-zinc-800 rounded-lg p-1 min-w-[200px] z-100">
          {/* Text models group */}
          {textModels.length > 0 && (
            <div>
              <p className="text-[10px] text-zinc-700 tracking-widest uppercase px-2 py-1">
                Google
              </p>
              {textModels.map((model) => {
                const isSelected = model.name === selectedModel
                return (
                  <button
                    key={model.name}
                    onClick={() => handleSelect(model.name)}
                    className={`flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer transition-colors ${
                      isSelected ? 'bg-zinc-800/60' : 'bg-transparent hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="flex-1 text-xs text-zinc-300">
                      {model.displayName.replace('models/', '')}
                    </span>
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
          )}

          {/* Divider between groups */}
          {(visionModels.length > 0 || customModelsList.length > 0) && textModels.length > 0 && (
            <div className="h-px bg-zinc-800 my-1" />
          )}

          {/* Vision models group */}
          {visionModels.length > 0 && (
            <div>
              <p className="text-[10px] text-zinc-700 tracking-widest uppercase px-2 py-1">
                Vision
              </p>
              {visionModels.map((model) => {
                const isSelected = model.name === selectedModel
                return (
                  <button
                    key={model.name}
                    onClick={() => handleSelect(model.name)}
                    className={`flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer transition-colors ${
                      isSelected ? 'bg-zinc-800/60' : 'bg-transparent hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="flex-1 text-xs text-zinc-300">
                      {model.displayName.replace('models/', '')}
                    </span>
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
          )}

          {/* Divider before custom models */}
          {customModelsList.length > 0 && (textModels.length > 0 || visionModels.length > 0) && (
            <div className="h-px bg-zinc-800 my-1" />
          )}

          {/* Custom models group */}
          {customModelsList.length > 0 && (
            <div>
              <p className="text-[10px] text-zinc-700 tracking-widest uppercase px-2 py-1">
                🔧 Custom
              </p>
              {customModelsList.map((model) => {
                const isSelected = model.name === selectedModel
                return (
                  <button
                    key={model.name}
                    onClick={() => handleSelect(model.name)}
                    className={`flex items-center gap-2 w-full px-2 py-1.5 rounded-md text-left cursor-pointer transition-colors ${
                      isSelected ? 'bg-zinc-800/60' : 'bg-transparent hover:bg-zinc-800/60'
                    }`}
                  >
                    <span className="flex-1 text-xs text-zinc-300">{model.displayName}</span>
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
          )}
        </div>
      )}
    </div>
  )
}
