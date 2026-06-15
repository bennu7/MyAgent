import { useState, useEffect } from 'react'
import { useSettingsStore } from '../../stores/settings-store'
import { Eye, Shield, AlertTriangle } from 'lucide-react'

export default function VisionFallbackSettings(): React.JSX.Element {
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
    providers
  } = useSettingsStore()

  const [enabled, setEnabled] = useState(visionFallbackEnabled)
  const [model1, setModel1] = useState(visionModel1)
  const [model2, setModel2] = useState(visionModel2)
  const [model3, setModel3] = useState(visionModel3)
  const [timeoutSec, setTimeoutSec] = useState(Math.round(visionTimeoutMs / 1000))
  const [isSaving, setIsSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [llmModels, setLlmModels] = useState<any[]>([])

  // Sync state with store
  useEffect(() => {
    setEnabled(visionFallbackEnabled)
    setModel1(visionModel1)
    setModel2(visionModel2)
    setModel3(visionModel3)
    setTimeoutSec(Math.round(visionTimeoutMs / 1000))
  }, [visionFallbackEnabled, visionModel1, visionModel2, visionModel3, visionTimeoutMs])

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
        console.error('Failed to load custom models in VisionFallbackSettings:', err)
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
      await setVisionFallbackEnabled(enabled)
      await setVisionModel1(model1)
      await setVisionModel2(model2)
      await setVisionModel3(model3)
      await setVisionTimeoutMs(timeoutSec * 1000)
      setSaved(true)
      setTimeout(() => setSaved(false), 2000)
    } catch (e) {
      console.error('Failed to save vision fallback settings:', e)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-6 animate-in fade-in duration-150">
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

      <div className="space-y-6">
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

        {/* Fallback Configs */}
        <div
          className={`space-y-4 transition-opacity duration-200 ${
            enabled ? 'opacity-100' : 'opacity-50 pointer-events-none'
          }`}
        >
          {/* Timeout */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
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
            <p className="text-[9px] text-muted-foreground">
              Final backup model used if both primary and secondary models fail.
            </p>
          </div>
        </div>

        {/* Action Button & Status Feedback */}
        <div className="flex items-center justify-between pt-4 border-t border-border">
          <div>
            {saved && (
              <span className="text-xs text-emerald-500 font-medium">
                ✓ Vision fallback settings saved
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
