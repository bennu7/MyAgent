import { useState, useEffect } from 'react'
import { useSettingsStore } from '../../stores/settings-store'
import { Eye, Shield, AlertTriangle, Save, Trash2 } from 'lucide-react'

export default function ModelFallbackSettings(): React.JSX.Element {
  const {
    availableModels,
    visionFallbackEnabled,
    visionModel1,
    visionModel2,
    visionModel3,
    visionTimeoutMs,
    setVisionFallbackEnabled,
    setVisionModel1,
    setVisionModel2,
    setVisionModel3,
    setVisionTimeoutMs,
    generalFallbackModel,
    setGeneralFallbackModel,
    providers
  } = useSettingsStore()

  // Vision Fallback Chain State
  const [enabled, setEnabled] = useState(visionFallbackEnabled)
  const [model1, setModel1] = useState(visionModel1)
  const [model2, setModel2] = useState(visionModel2)
  const [model3, setModel3] = useState(visionModel3)
  const [timeoutSec, setTimeoutSec] = useState(Math.round(visionTimeoutMs / 1000))
  const [isSavingVision, setIsSavingVision] = useState(false)
  const [savedVision, setSavedVision] = useState(false)

  // General Fallback Model State
  const [fallbackModel, setFallbackModel] = useState(generalFallbackModel)
  const [isSavingGeneral, setIsSavingGeneral] = useState(false)
  const [savedGeneral, setSavedGeneral] = useState(false)

  const [llmModels, setLlmModels] = useState<any[]>([])

  // Sync state with store
  useEffect(() => {
    setEnabled(visionFallbackEnabled)
    setModel1(visionModel1)
    setModel2(visionModel2)
    setModel3(visionModel3)
    setTimeoutSec(Math.round(visionTimeoutMs / 1000))
  }, [visionFallbackEnabled, visionModel1, visionModel2, visionModel3, visionTimeoutMs])

  useEffect(() => {
    setFallbackModel(generalFallbackModel)
  }, [generalFallbackModel])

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
        console.error('Failed to load custom models in ModelFallbackSettings:', err)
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

  const handleSaveVision = async (): Promise<void> => {
    setIsSavingVision(true)
    setSavedVision(false)
    try {
      await setVisionFallbackEnabled(enabled)
      await setVisionModel1(model1)
      await setVisionModel2(model2)
      await setVisionModel3(model3)
      await setVisionTimeoutMs(timeoutSec * 1000)
      setSavedVision(true)
      setTimeout(() => setSavedVision(false), 2000)
    } catch (e) {
      console.error('Failed to save vision fallback settings:', e)
    } finally {
      setIsSavingVision(false)
    }
  }

  const handleSaveGeneral = async (): Promise<void> => {
    setIsSavingGeneral(true)
    setSavedGeneral(false)
    try {
      await setGeneralFallbackModel(fallbackModel)
      setSavedGeneral(true)
      setTimeout(() => setSavedGeneral(false), 2000)
    } catch (e) {
      console.error('Failed to save general fallback settings:', e)
    } finally {
      setIsSavingGeneral(false)
    }
  }

  const handleClearGeneral = async (): Promise<void> => {
    setIsSavingGeneral(true)
    setSavedGeneral(false)
    try {
      await setGeneralFallbackModel('')
      setFallbackModel('')
      setSavedGeneral(true)
      setTimeout(() => setSavedGeneral(false), 2000)
    } catch (e) {
      console.error('Failed to clear general fallback setting:', e)
    } finally {
      setIsSavingGeneral(false)
    }
  }

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-8 animate-in fade-in duration-150">
      {/* ── SECTION 1: VISION FALLBACK CHAIN ── */}
      <div className="space-y-4">
        <div>
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Eye className="size-4 text-muted-foreground" />
            Vision Fallback Chain
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Convert images to detailed text descriptions automatically when sending to text-only
            models.
          </p>
        </div>

        <div className="space-y-4">
          {/* Toggle Switch */}
          <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-panel/20">
            <div className="space-y-0.5 pr-4">
              <label className="text-xs font-medium text-foreground">Enable Vision Fallback</label>
              <p className="text-[10px] text-muted-foreground">
                When enabled, images sent to text-only models will first be described by a vision
                model.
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

          {/* Fallback Chain Configs */}
          <div
            className={`space-y-4 transition-opacity duration-200 ${
              enabled ? 'opacity-100' : 'opacity-50 pointer-events-none'
            }`}
          >
            {/* Timeout */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-muted-foreground">
                Timeout Per Attempt (seconds)
              </label>
              <input
                type="number"
                min={3}
                max={120}
                value={timeoutSec}
                onChange={(e) => setTimeoutSec(Math.max(3, parseInt(e.target.value, 10) || 10))}
                className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors"
              />
              <p className="text-[9px] text-muted-foreground">
                Max duration to wait for each vision model before falling back to the next one.
              </p>
            </div>

            {/* Vision Model 1 */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                <Shield className="size-3.5 text-emerald-500" />
                Vision Model 1 (Primary)
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <select
                    value={model1}
                    onChange={(e) => setModel1(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
                  >
                    <option value="">-- Select primary vision model --</option>
                    {llmModels.map((m) => (
                      <option key={`m1-${m.name}`} value={m.name}>
                        {`${(m.provider || 'unknown').toLowerCase()}/${m.name}${m.type === 'vision' ? ' [Vision]' : ''}`}
                      </option>
                    ))}
                  </select>
                </div>
                {model1 && (
                  <button
                    onClick={() => setModel1('')}
                    className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                    title="Clear Model 1"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[9px] text-muted-foreground">
                First model attempted to analyze and describe the image.
              </p>
            </div>

            {/* Vision Model 2 */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                <Shield className="size-3.5 text-blue-500" />
                Vision Model 2 (Secondary Fallback)
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <select
                    value={model2}
                    onChange={(e) => setModel2(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
                  >
                    <option value="">-- Select secondary vision model --</option>
                    {llmModels.map((m) => (
                      <option key={`m2-${m.name}`} value={m.name}>
                        {`${(m.provider || 'unknown').toLowerCase()}/${m.name}${m.type === 'vision' ? ' [Vision]' : ''}`}
                      </option>
                    ))}
                  </select>
                </div>
                {model2 && (
                  <button
                    onClick={() => setModel2('')}
                    className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                    title="Clear Model 2"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[9px] text-muted-foreground">
                Backup model used if the primary model fails or times out.
              </p>
            </div>

            {/* Vision Model 3 */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                <AlertTriangle className="size-3.5 text-amber-500" />
                Vision Model 3 (Tertiary Fallback)
              </label>
              <div className="flex items-center gap-2">
                <div className="flex-1">
                  <select
                    value={model3}
                    onChange={(e) => setModel3(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
                  >
                    <option value="">-- Select tertiary vision model --</option>
                    {llmModels.map((m) => (
                      <option key={`m3-${m.name}`} value={m.name}>
                        {`${(m.provider || 'unknown').toLowerCase()}/${m.name}${m.type === 'vision' ? ' [Vision]' : ''}`}
                      </option>
                    ))}
                  </select>
                </div>
                {model3 && (
                  <button
                    onClick={() => setModel3('')}
                    className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors cursor-pointer"
                    title="Clear Model 3"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[9px] text-muted-foreground">
                Final backup model used if both primary and secondary models fail.
              </p>
            </div>
          </div>

          {/* Action Button & Status Feedback for Vision Fallback */}
          <div className="flex items-center justify-between">
            <div>
              {savedVision && (
                <span className="text-xs text-emerald-500 font-medium">
                  ✓ Vision fallback settings saved
                </span>
              )}
            </div>
            <button
              onClick={handleSaveVision}
              disabled={isSavingVision}
              className="px-4 py-2 rounded-lg text-xs bg-accent hover:bg-accent/80 text-accent-foreground font-semibold shadow-md transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-1"
            >
              <Save className="size-3.5" />
              {isSavingVision ? 'Saving...' : 'Save Vision Chain'}
            </button>
          </div>
        </div>
      </div>

      <hr className="border-border" />

      {/* ── SECTION 2: GENERAL FALLBACK MODEL ── */}
      <div className="space-y-4">
        <div>
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
            <AlertTriangle className="size-4 text-amber-500" />
            General Fallback Model
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Global backup model to automatically failover to when the primary LLM provider is down
            or rate-limited.
          </p>
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground">
              Select Backup Model
            </label>
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <select
                  value={fallbackModel}
                  onChange={(e) => setFallbackModel(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
                >
                  <option value="">-- No general fallback --</option>
                  {llmModels.map((m) => (
                    <option key={`fallback-${m.name}`} value={m.name}>
                      {`${(m.provider || 'unknown').toLowerCase()}/${m.name}`}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={handleSaveGeneral}
                disabled={isSavingGeneral}
                className="px-4 py-2 rounded-lg text-xs bg-accent hover:bg-accent/80 text-accent-foreground font-semibold shadow-md transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap flex items-center gap-1"
              >
                <Save className="size-3.5" />
                {isSavingGeneral ? 'Saving...' : 'Save Fallback'}
              </button>
              {generalFallbackModel && (
                <button
                  onClick={handleClearGeneral}
                  disabled={isSavingGeneral}
                  className="px-3 py-2 rounded-lg text-xs bg-destructive hover:bg-destructive/80 text-destructive-foreground font-semibold shadow-md transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap flex items-center gap-1"
                >
                  <Trash2 className="size-3.5" />
                  Clear
                </button>
              )}
            </div>
          </div>
          {savedGeneral && (
            <p className="text-[10px] text-emerald-500 font-medium">
              ✓ General fallback settings updated successfully
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
