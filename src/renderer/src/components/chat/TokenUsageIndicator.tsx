import { useState } from 'react'

interface Props {
  modelName: string
  availableModels: any[]
  usage: { inputTokens: number; outputTokens: number } | null
  sessionBase: { baseTokens: number; contextLimit: number; budget: number } | null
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

  const contextWindow = sessionBase?.contextLimit || getContextWindow(modelName, availableModels)
  const totalTokens = sessionBase
    ? sessionBase.baseTokens + inputTokens
    : (usage?.inputTokens || 0) + (usage?.outputTokens || 0)
  const percentage = Math.min(100, Math.max(0, (totalTokens / contextWindow) * 100))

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

  const foundModel = availableModels.find((m) => m.name === modelName)
  const displayName =
    foundModel?.displayName?.replace('models/', '') || modelName.replace('models/', '')

  const formatNum = (num: number) => num.toLocaleString('en-US')

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 18,
        height: 18,
        cursor: 'pointer'
      }}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" style={{ transform: 'rotate(-90deg)' }}>
        <circle
          cx="8"
          cy="8"
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.08)"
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
        <div
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 230,
            padding: 10,
            borderRadius: 8,
            border: '1.5px solid rgba(63, 63, 70, 0.4)',
            backgroundColor: 'rgba(9, 9, 11, 0.95)',
            backdropFilter: 'blur(12px)',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
            zIndex: 1000,
            pointerEvents: 'none',
            color: '#f4f4f5',
            fontFamily: 'inherit',
            display: 'flex',
            flexDirection: 'column',
            gap: 6
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: '#e4e4e7',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: 150
              }}
              title={displayName}
            >
              {displayName}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: strokeColor
              }}
            >
              {percentage.toFixed(1)}%
            </span>
          </div>

          <div style={{ height: 1, background: 'rgba(63, 63, 70, 0.4)' }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#a1a1aa' }}>Session Base:</span>
              <span style={{ fontWeight: 500 }}>
                {formatNum(sessionBase?.baseTokens || usage?.inputTokens || 0)} tkn
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#a1a1aa' }}>Draft Input:</span>
              <span style={{ fontWeight: 500 }}>{formatNum(inputTokens)} tkn</span>
            </div>
            {usage && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a1a1aa' }}>Last Response:</span>
                <span style={{ fontWeight: 500 }}>{formatNum(usage.outputTokens)} tkn</span>
              </div>
            )}
            {sessionBase && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#a1a1aa' }}>Safe Budget:</span>
                <span style={{ fontWeight: 500 }}>{formatNum(sessionBase.budget)} tkn</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
              <span style={{ color: '#e4e4e7', fontWeight: 500 }}>Estimated Context:</span>
              <span style={{ fontWeight: 600 }}>{formatNum(totalTokens)} tkn</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#a1a1aa' }}>Context Limit:</span>
              <span style={{ color: '#d4d4d8' }}>{formatNum(contextWindow)} tkn</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
