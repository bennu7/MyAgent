export interface CustomModelFieldsValue {
  modelId: string
  displayName: string
  contextWindow: number
  maxOutput: number
  supportVision: boolean
}

interface CustomModelFieldsProps {
  value: CustomModelFieldsValue
  onChange: (patch: Partial<CustomModelFieldsValue>) => void
  /** 'stacked' matches CustomModelsSection's full-width layout; 'compact' matches
   *  CustomProvidersSection's inline sub-form used before a model is added to a list. */
  layout?: 'stacked' | 'compact'
  modelIdDisabled?: boolean
  modelIdPlaceholder?: string
  displayNamePlaceholder?: string
}

/**
 * Shared model metadata fields (Model ID, Display Name, Context Window,
 * Max Output Tokens, Vision support) reused by CustomModelsSection and
 * CustomProvidersSection so both stay in sync when new fields are added.
 */
export default function CustomModelFields({
  value,
  onChange,
  layout = 'stacked',
  modelIdDisabled = false,
  modelIdPlaceholder,
  displayNamePlaceholder
}: CustomModelFieldsProps): React.JSX.Element {
  if (layout === 'compact') {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[9px] text-muted-foreground mb-0.5">Model ID</label>
            <input
              type="text"
              value={value.modelId}
              onChange={(e) => onChange({ modelId: e.target.value })}
              disabled={modelIdDisabled}
              placeholder={modelIdPlaceholder || 'e.g., deepseek-chat, llama3'}
              className="w-full px-2 py-1 rounded bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
            />
          </div>
          <div>
            <label className="block text-[9px] text-muted-foreground mb-0.5">
              Display Name (Optional)
            </label>
            <input
              type="text"
              value={value.displayName}
              onChange={(e) => onChange({ displayName: e.target.value })}
              placeholder={displayNamePlaceholder || 'e.g., DeepSeek Chat'}
              className="w-full px-2 py-1 rounded bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-1.5 text-[10px] text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={value.supportVision}
              onChange={(e) => onChange({ supportVision: e.target.checked })}
              className="rounded border-border text-accent focus:ring-accent bg-muted w-3.5 h-3.5 cursor-pointer"
            />
            <span>Supports Vision</span>
          </label>

          <div className="flex items-center gap-1.5">
            <label className="text-[9px] text-muted-foreground">Context Window:</label>
            <input
              type="number"
              value={value.contextWindow}
              onChange={(e) => onChange({ contextWindow: parseInt(e.target.value, 10) || 0 })}
              className="w-20 px-1.5 py-0.5 rounded bg-muted border border-border text-foreground text-[10px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent font-mono"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[9px] text-muted-foreground">Max Output:</label>
            <input
              type="number"
              value={value.maxOutput}
              onChange={(e) => onChange({ maxOutput: parseInt(e.target.value, 10) || 0 })}
              className="w-20 px-1.5 py-0.5 rounded bg-muted border border-border text-foreground text-[10px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent font-mono"
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div>
        <label className="block text-[10px] font-medium text-muted-foreground mb-1">
          Model ID{' '}
          {modelIdDisabled && (
            <span className="text-accent text-[9px] font-normal ml-1">(Cannot be changed)</span>
          )}
        </label>
        <input
          type="text"
          value={value.modelId}
          onChange={(e) => onChange({ modelId: e.target.value })}
          disabled={modelIdDisabled}
          placeholder={modelIdPlaceholder}
          className={`w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs ${
            modelIdDisabled ? 'opacity-60 cursor-not-allowed' : ''
          }`}
        />
      </div>

      <div>
        <label className="block text-[10px] font-medium text-muted-foreground mb-1">
          Display Name
        </label>
        <input
          type="text"
          value={value.displayName}
          onChange={(e) => onChange({ displayName: e.target.value })}
          placeholder={displayNamePlaceholder}
          className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs"
        />
      </div>

      <div>
        <label className="block text-[10px] font-medium text-muted-foreground mb-1">
          Context Window (tokens)
        </label>
        <input
          type="number"
          min={4096}
          step={1000}
          value={value.contextWindow}
          onChange={(e) =>
            onChange({ contextWindow: Math.max(4096, parseInt(e.target.value, 10) || 0) })
          }
          placeholder="e.g., 1000000"
          className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs"
        />
      </div>

      <div>
        <label className="block text-[10px] font-medium text-muted-foreground mb-1">
          Max Output Tokens
        </label>
        <input
          type="number"
          min={1024}
          step={1000}
          value={value.maxOutput}
          onChange={(e) =>
            onChange({ maxOutput: Math.max(1024, parseInt(e.target.value, 10) || 0) })
          }
          placeholder="e.g., 128000"
          className="w-full px-3 py-1.5 rounded-lg bg-muted border border-border text-foreground placeholder-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background focus:border-accent transition-colors text-xs"
        />
      </div>

      <div className="flex items-center gap-2 pt-1 select-none">
        <input
          type="checkbox"
          id="supportVision"
          checked={value.supportVision}
          onChange={(e) => onChange({ supportVision: e.target.checked })}
          className="rounded border-border text-accent focus:ring-accent bg-muted w-3.5 h-3.5 cursor-pointer"
        />
        <label
          htmlFor="supportVision"
          className="text-[10px] font-medium text-muted-foreground cursor-pointer"
        >
          Support Image Input (Vision)
        </label>
      </div>
    </div>
  )
}
