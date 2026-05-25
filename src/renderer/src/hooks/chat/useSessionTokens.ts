import { useState, useEffect, useMemo } from 'react'

interface SessionTokensOptions {
  projectId?: string
  agentId?: string
  selectedModel: string
  messageCount: number
}

interface SessionTokenBase {
  baseTokens: number
  contextLimit: number
  budget: number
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

export function useSessionTokens({
  projectId,
  agentId,
  selectedModel,
  messageCount
}: SessionTokensOptions) {
  const [input, setInput] = useState('')
  const [sessionTokenBase, setSessionTokenBase] = useState<SessionTokenBase | null>(null)

  const inputTokenEstimate = useMemo(() => estimateDraftTokens(input), [input])

  useEffect(() => {
    const loadSessionTokenBase = async () => {
      if (!projectId || !agentId || !selectedModel) {
        setSessionTokenBase(null)
        return
      }

      try {
        const result = await window.api.token.getSessionBaseSize({
          projectId,
          agentId,
          model: selectedModel
        })
        if (result.success) {
          setSessionTokenBase({
            baseTokens: result.baseTokens,
            contextLimit: result.contextLimit,
            budget: result.budget
          })
        }
      } catch (error) {
        console.error('Failed to load session token size:', error)
      }
    }

    loadSessionTokenBase()
  }, [projectId, agentId, selectedModel, messageCount])

  return {
    input,
    setInput,
    sessionTokenBase,
    inputTokenEstimate
  }
}
