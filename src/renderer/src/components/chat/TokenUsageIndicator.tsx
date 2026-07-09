import { useState } from 'react'

interface Props {
  modelName: string
  availableModels: any[]
  usage: { inputTokens: number; outputTokens: number; cachedReadTokens?: number } | null
  sessionBase: {
    baseTokens: number
    contextLimit: number
    budget: number
    autoCompactTriggerBudget?: number
    autoCompactTargetBudget?: number
    manualCompactTargetBudget?: number
    maxOutputLimit?: number
  } | null
  inputTokens: number
}

export default function TokenUsageIndicator({
  modelName,
  availableModels,
  usage,
  sessionBase,
  inputTokens
}: Props): React.JSX.Element | null {
  const [hovered, setHovered] = useState(false)

  if (!usage && !sessionBase) return null

  const getContextWindow = (mName: string, models: any[]): number => {
    const found = models.find((m) => m.name === mName)
    if (found?.contextWindow) {
      return found.contextWindow
    }
    const lowerName = mName.toLowerCase()
    if (
      lowerName.includes('1m') ||
      lowerName.includes('1000k') ||
      lowerName.includes('1,000,000')
    ) {
      return 1000000
    }
    if (lowerName.includes('gemini')) {
      if (lowerName.includes('pro')) {
        return 2097152
      }
      return 1048576
    }
    if (lowerName.includes('gpt') || lowerName.includes('o1') || lowerName.includes('o3')) {
      if (
        lowerName.includes('o3-mini') ||
        (lowerName.includes('o1') && !lowerName.includes('mini'))
      ) {
        return 200000
      }
      return 128000
    }
    if (lowerName.includes('claude-3-5') || lowerName.includes('claude-3')) {
      return 200000
    }
    if (lowerName.includes('llama-3')) {
      if (
        lowerName.includes('128k') ||
        lowerName.includes('70b') ||
        lowerName.includes('8b') ||
        lowerName.includes('405b')
      ) {
        return 128000
      }
      return 8192
    }
    if (lowerName.includes('mistral') || lowerName.includes('mixtral')) {
      return 32768
    }
    if (lowerName.includes('deepseek')) {
      return 64000
    }
    return 128000
  }

  const parseModelName = (modelId: string) => {
    if (modelId.includes(':')) {
      return modelId.split(':').slice(1).join(':')
    }
    return modelId
  }
  const cleanModelName = parseModelName(modelName)
  const foundModel = availableModels.find((m) => {
    if (modelName.includes(':')) {
      const parts = modelName.split(':')
      return (m as any).provider === parts[0] && m.name === parts.slice(1).join(':')
    }
    return m.name === modelName
  })
  const maxOutput = foundModel?.maxOutput
  const displayName =
    foundModel?.displayName?.replace('models/', '') || cleanModelName.replace('models/', '')

  const contextWindow =
    sessionBase?.contextLimit || getContextWindow(cleanModelName, availableModels)
  const totalTokens = sessionBase
    ? sessionBase.baseTokens + inputTokens
    : (usage?.inputTokens || 0) + (usage?.outputTokens || 0)
  const percentage = Math.min(100, Math.max(0, (totalTokens / contextWindow) * 100))

  const totalInputTokens = sessionBase
    ? sessionBase.baseTokens + inputTokens
    : usage?.inputTokens || 0

  const maxOutputLimit = sessionBase?.maxOutputLimit ?? (maxOutput !== undefined ? maxOutput : 8000)

  const inputPct = Math.min(100, Math.max(0, (totalInputTokens / contextWindow) * 100))
  const outputPct = (maxOutputLimit / contextWindow) * 100
  const effectiveOutputPct = Math.min(outputPct, 100 - inputPct)

  const cachedReadTokens = Math.min(usage?.cachedReadTokens || 0, totalInputTokens)
  const cachedPct = Math.min(100, Math.max(0, (cachedReadTokens / contextWindow) * 100))
  const nonCachedInputPct = Math.max(0, inputPct - cachedPct)

  let strokeColor = '#10b981'
  if (percentage > 80) {
    strokeColor = '#ef4444'
  } else if (percentage > 50) {
    strokeColor = '#f59e0b'
  }

  const radius = 6
  const strokeWidth = 1.8
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference - (percentage / 100) * circumference

  const formatNum = (num: number) => num.toLocaleString('en-US')

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="relative inline-flex items-center justify-center w-[18px] h-[18px] cursor-pointer"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" className="-rotate-90">
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="rgb(from var(--muted-foreground) r g b / 0.15)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.35s ease' }}
        />
      </svg>

      {hovered && (
        <div className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 w-[230px] p-2.5 rounded-lg border border-border/40 bg-background/95 backdrop-blur-xl shadow-2xl z-[1000] pointer-events-none text-foreground flex flex-col gap-1.5">
          <div className="flex justify-between items-center">
            <span
              className="text-[11px] font-semibold text-foreground whitespace-nowrap overflow-hidden text-ellipsis max-w-[150px]"
              title={displayName}
            >
              {displayName}
            </span>
            <span className="text-[11px] font-bold" style={{ color: strokeColor }}>
              {percentage.toFixed(1)}%
            </span>
          </div>

          {/* Segmented Progress Bar Horizontal */}
          <div className="w-full h-1.5 rounded-full bg-muted/20 overflow-hidden flex mt-1">
            {cachedReadTokens > 0 && (
              <div
                className="h-full bg-cyan-500 transition-all duration-300"
                style={{ width: `${cachedPct}%` }}
                title={`Cached Input: ${cachedPct.toFixed(1)}%`}
              />
            )}
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${nonCachedInputPct}%` }}
              title={`New Input: ${nonCachedInputPct.toFixed(1)}%`}
            />
            <div
              className="h-full bg-amber-500 transition-all duration-300"
              style={{ width: `${effectiveOutputPct}%` }}
              title={`Output Reserve: ${effectiveOutputPct.toFixed(1)}%`}
            />
          </div>

          {/* Legenda Segmented Bar */}
          <div className="flex justify-between items-center text-[9px] mt-0.5 text-muted-foreground flex-wrap gap-x-2">
            {cachedReadTokens > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-500" />
                Cached: {cachedPct.toFixed(0)}%
              </span>
            )}
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              New Input: {nonCachedInputPct.toFixed(0)}%
            </span>
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              Out Reserve: {effectiveOutputPct.toFixed(0)}%
            </span>
          </div>

          <div className="h-px bg-border/40 my-1" />

          <div className="flex flex-col gap-1 text-[10px]">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Session Base:</span>
              <span className="font-medium">
                {formatNum(
                  sessionBase?.baseTokens !== undefined
                    ? sessionBase.baseTokens
                    : Math.min(usage?.inputTokens || 0, contextWindow)
                )}{' '}
                tkn
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Draft Input:</span>
              <span className="font-medium">{formatNum(inputTokens)} tkn</span>
            </div>
            {usage && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Last Response:</span>
                <span className="font-medium">{formatNum(usage.outputTokens)} tkn</span>
              </div>
            )}
            {cachedReadTokens > 0 && (
              <div className="flex justify-between text-cyan-400">
                <span className="flex items-center gap-1 font-medium">
                  <span>⚡ Cached:</span>
                </span>
                <span className="font-semibold">{formatNum(cachedReadTokens)} tkn</span>
              </div>
            )}
            {sessionBase && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Safe Budget:</span>
                <span className="font-medium">{formatNum(sessionBase.budget)} tkn</span>
              </div>
            )}
            {sessionBase?.autoCompactTargetBudget !== undefined && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Compact Target:</span>
                <span className="font-medium">
                  {formatNum(sessionBase.autoCompactTargetBudget)} tkn
                </span>
              </div>
            )}
            <div className="flex justify-between mt-0.5">
              <span className="text-foreground font-medium">Estimated Context:</span>
              <span className="font-semibold">{formatNum(totalTokens)} tkn</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Context Limit:</span>
              <span className="text-muted-foreground">{formatNum(contextWindow)} tkn</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Max Output Limit:</span>
              <span className="text-muted-foreground">{formatNum(maxOutputLimit)} tkn</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
