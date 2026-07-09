import { useState, useEffect, useMemo, useCallback } from 'react'

interface SessionTokensOptions {
  sessionId?: string | null
  selectedModel: string
  messageCount: number
}

interface SessionTokenBase {
  baseTokens: number
  contextLimit: number
  maxOutputLimit?: number
  budget: number
  autoCompactTriggerBudget?: number
  autoCompactTargetBudget?: number
  manualCompactTargetBudget?: number
}

function estimateDraftTokens(text: string): number {
  if (!text.trim()) return 0
  if (/[\u{1F300}-\u{1FAFF}\u3040-\u30ff\u3400-\u9fff]/u.test(text)) {
    return Math.ceil(text.length * 1.33 * 1.15)
  }
  if (
    text.includes('```') ||
    ['const ', 'function ', 'import ', '=>', '{', '}'].some((hint) => text.includes(hint))
  ) {
    return Math.ceil((text.length / 3.2) * 1.15)
  }
  return Math.ceil((text.length / 3.5) * 1.15)
}

export function useSessionTokens({ sessionId, selectedModel, messageCount }: SessionTokensOptions) {
  const [input, setInput] = useState('')
  const [sessionTokenBase, setSessionTokenBase] = useState<SessionTokenBase | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [recommendedTier, setRecommendedTier] = useState<'fast' | 'standard' | 'powerful' | null>(
    null
  )
  const [taskType, setTaskType] = useState<string | null>(null)

  const inputTokenEstimate = useMemo(() => estimateDraftTokens(input), [input])

  useEffect(() => {
    if (!input.trim()) {
      setRecommendedTier(null)
      setTaskType(null)
      return
    }

    const timer = setTimeout(async () => {
      try {
        const result = await window.api.agent.classifyTask({ prompt: input })
        if (result.success) {
          setRecommendedTier(result.recommendedTier)
          setTaskType(result.taskType)
        }
      } catch (error) {
        console.error('Failed to classify task:', error)
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [input])

  const loadSessionTokenBase = useCallback(async () => {
    if (!sessionId || !selectedModel) {
      setSessionTokenBase(null)
      return
    }

    try {
      const result = await window.api.token.getSessionBaseSize({
        sessionId,
        model: selectedModel
      })
      if (result.success) {
        setSessionTokenBase({
          baseTokens: result.baseTokens,
          contextLimit: result.contextLimit,
          budget: result.budget,
          autoCompactTriggerBudget: result.autoCompactTriggerBudget,
          autoCompactTargetBudget: result.autoCompactTargetBudget,
          manualCompactTargetBudget: result.manualCompactTargetBudget
        })
      }
    } catch (error) {
      console.error('Failed to load session token size:', error)
    }
  }, [sessionId, selectedModel])

  useEffect(() => {
    loadSessionTokenBase()
  }, [loadSessionTokenBase, messageCount, refreshKey])

  const refreshTokenBase = useCallback(() => {
    setRefreshKey((prev) => prev + 1)
  }, [])

  return {
    input,
    setInput,
    sessionTokenBase,
    inputTokenEstimate,
    refreshTokenBase,
    recommendedTier,
    taskType
  }
}
