import { useState, useEffect } from 'react'
import { useSettingsStore } from '../../stores/settings-store'
import { Shuffle, Sparkles, Zap, Flame } from 'lucide-react'

export default function RoutingSettings(): React.JSX.Element {
  const {
    availableModels,
    autoRouteEnabled,
    autoRouteFastModel,
    autoRouteStandardModel,
    autoRoutePowerfulModel,
    setAutoRouteEnabled,
    setAutoRouteFastModel,
    setAutoRouteStandardModel,
    setAutoRoutePowerfulModel,
    multiAgentEnabled,
    setMultiAgentEnabled,
    disableQuotaLimits,
    setDisableQuotaLimits,
    providers
  } = useSettingsStore()

  const [enabled, setEnabled] = useState(autoRouteEnabled)
  const [fastModel, setFastModel] = useState(autoRouteFastModel)
  const [standardModel, setStandardModel] = useState(autoRouteStandardModel)
  const [powerfulModel, setPowerfulModel] = useState(autoRoutePowerfulModel)
  const [multiAgent, setMultiAgent] = useState(multiAgentEnabled)
  const [disableQuota, setDisableQuota] = useState(disableQuotaLimits)
  const [isSaving, setIsSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [llmModels, setLlmModels] = useState<any[]>([])

  // Sync state with store
  useEffect(() => {
    setEnabled(autoRouteEnabled)
    setFastModel(autoRouteFastModel)
    setStandardModel(autoRouteStandardModel)
    setPowerfulModel(autoRoutePowerfulModel)
    setMultiAgent(multiAgentEnabled)
    setDisableQuota(disableQuotaLimits)
  }, [
    autoRouteEnabled,
    autoRouteFastModel,
    autoRouteStandardModel,
    autoRoutePowerfulModel,
    multiAgentEnabled,
    disableQuotaLimits
  ])

  // Filter models exactly like ModelDropdown.tsx
  useEffect(() => {
    const loadAndFilterModels = async () => {
      const baseModels = availableModels.filter(
        (m) => m.provider !== 'openrouter' && (m.type === 'text' || m.type === 'vision')
      )

      let customList: any[] = []
      try {
        const result = await window.api.customModel.list()
        if (result.success && Array.isArray(result.models)) {
          const activeProviders = new Set(
            availableModels
              .filter((m) => m.provider && providers[m.provider]?.apiKey)
              .map((m) => m.provider)
          )
          customList = result.models
            .filter((m: any) => activeProviders.has(m.provider))
            .map((m: any) => ({
              name: m.model_id,
              displayName: m.display_name,
              provider: m.provider,
              type: 'text' as const
            }))
        }
      } catch (err) {
        console.error('Failed to load custom models in RoutingSettings:', err)
      }

      const merged: any[] = [...baseModels]
      customList.forEach((cm) => {
        if (!merged.some((m) => m.name === cm.name)) {
          merged.push(cm)
        }
      })

      setLlmModels(merged)
    }

    loadAndFilterModels()
  }, [availableModels, providers])

  const handleSave = async (): Promise<void> => {
    setIsSaving(true)
    setSaved(false)
    try {
      await setAutoRouteEnabled(enabled)
      await setAutoRouteFastModel(fastModel)
      await setAutoRouteStandardModel(standardModel)
      await setAutoRoutePowerfulModel(powerfulModel)
      await setMultiAgentEnabled(multiAgent)
      await setDisableQuotaLimits(disableQuota)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      console.error('Failed to save routing settings:', e)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-6 animate-in fade-in duration-150">
      <div>
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
          <Shuffle className="size-4 text-muted-foreground" />
          Model Auto-Routing
        </h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Automatically route prompts to the optimal model based on task complexity.
        </p>
      </div>

      <div className="space-y-6">
        {/* Toggle Switch */}
        <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-panel/20">
          <div className="space-y-0.5 pr-4">
            <label className="text-xs font-medium text-foreground">Enable Auto-Routing</label>
            <p className="text-[10px] text-muted-foreground">
              When enabled, MyAgent will override the selected chat model and route prompts
              dynamically.
            </p>
          </div>
          <button
            onClick={() => setEnabled(!enabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
              enabled ? 'bg-accent' : 'bg-muted'
            }`}
          >
            <span
              className={`pointer-events-none inline-block size-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                enabled ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Multi-Agent Toggle Switch */}
        <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-panel/20">
          <div className="space-y-0.5 pr-4">
            <label className="text-xs font-medium text-foreground">
              Enable Multi-Agent (Orchestrator-Worker)
            </label>
            <p className="text-[10px] text-muted-foreground">
              When enabled, complex tasks will be decomposed into multiple subtasks and executed
              sequentially by worker agents.
            </p>
          </div>
          <button
            onClick={() => setMultiAgent(!multiAgent)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
              multiAgent ? 'bg-accent' : 'bg-muted'
            }`}
          >
            <span
              className={`pointer-events-none inline-block size-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                multiAgent ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Disable Quota/Budget Limits Toggle Switch */}
        <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-panel/20">
          <div className="space-y-0.5 pr-4">
            <label className="text-xs font-medium text-foreground">
              Disable Quota/Budget Limits
            </label>
            <p className="text-[10px] text-muted-foreground">
              Bypasses search/read quota, total tool call limits, per-step batch cap (6→12),
              governor read-reserve for analysis, and architecture supporting-read cap. Max steps
              and duplicate-loop detection remain active.
            </p>
          </div>
          <button
            onClick={() => setDisableQuota(!disableQuota)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
              disableQuota ? 'bg-accent' : 'bg-muted'
            }`}
          >
            <span
              className={`pointer-events-none inline-block size-4 transform rounded-full bg-background shadow-lg ring-0 transition duration-200 ease-in-out ${
                disableQuota ? 'translate-x-4' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Tier Configs */}
        <div
          className={`space-y-4 transition-opacity duration-200 ${enabled ? 'opacity-100' : 'opacity-50 pointer-events-none'}`}
        >
          {/* Fast Tier */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <Zap className="size-3.5 text-amber-500" />
              Fast Tier Model
            </label>
            <select
              value={fastModel}
              onChange={(e) => setFastModel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
            >
              <option value="">-- Select fast model --</option>
              {llmModels.map((m) => (
                <option key={`fast-${m.name}`} value={m.name}>
                  {`${(m.provider || 'unknown').toLowerCase()}/${m.name}`}
                </option>
              ))}
            </select>
            <p className="text-[9px] text-muted-foreground">
              Used for simple questions, greetings, and short non-code queries.
            </p>
          </div>

          {/* Standard Tier */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <Sparkles className="size-3.5 text-accent" />
              Standard Tier Model
            </label>
            <select
              value={standardModel}
              onChange={(e) => setStandardModel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
            >
              <option value="">-- Select standard model --</option>
              {llmModels.map((m) => (
                <option key={`std-${m.name}`} value={m.name}>
                  {`${(m.provider || 'unknown').toLowerCase()}/${m.name}`}
                </option>
              ))}
            </select>
            <p className="text-[9px] text-muted-foreground">
              Used for debugging, file edits, and most code modifications.
            </p>
          </div>

          {/* Powerful Tier */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
              <Flame className="size-3.5 text-rose-500" />
              Powerful Tier Model
            </label>
            <select
              value={powerfulModel}
              onChange={(e) => setPowerfulModel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
            >
              <option value="">-- Select powerful model --</option>
              {llmModels.map((m) => (
                <option key={`power-${m.name}`} value={m.name}>
                  {`${(m.provider || 'unknown').toLowerCase()}/${m.name}`}
                </option>
              ))}
            </select>
            <p className="text-[9px] text-muted-foreground">
              Used for codebase-wide analyses, audits, and large structural refactoring.
            </p>
          </div>
        </div>

        {/* Action Button & Status Feedback */}
        <div className="flex items-center justify-between pt-4 border-t border-border">
          <div>
            {saved && (
              <span className="text-xs text-emerald-500 font-medium">
                ✓ Auto-routing settings saved
              </span>
            )}
          </div>
          <button
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 py-2 rounded-lg text-xs bg-accent hover:bg-accent/80 text-accent-foreground font-semibold shadow-md transition-colors disabled:opacity-50 cursor-pointer"
          >
            {isSaving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  )
}
