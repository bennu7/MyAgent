import type { ReasoningKind } from './types'

export const MAX_REASONING_PART_CHARS = 32_000
export const MAX_REASONING_TOTAL_CHARS = 64_000

export interface ReasoningDisplayPart {
  id: string
  step: number
  kind: ReasoningKind
  content: string
  truncated?: boolean
}

export function firstNonBlank(...values: Array<string | null | undefined>): string | undefined {
  for (const value of values) {
    if (value?.trim()) return value
  }
  return undefined
}

export function shouldPreserveReasoningContent(model: string): boolean {
  return /(?:^|[-/])(?:glm|mimo)/i.test(model) && !/deepseek/i.test(model)
}

export function capReasoningText(
  text: string,
  maxChars: number = MAX_REASONING_PART_CHARS
): { content: string; truncated: boolean } {
  const trimmed = text.trim()
  if (trimmed.length <= maxChars) {
    return { content: trimmed, truncated: false }
  }
  const suffix = '\n\n[Reasoning truncated]'
  const contentLimit = Math.max(0, maxChars - suffix.length)
  return {
    content: `${trimmed.slice(0, contentLimit)}${suffix}`.slice(0, maxChars),
    truncated: true
  }
}

export function capReasoningParts(parts: ReasoningDisplayPart[]): ReasoningDisplayPart[] {
  const capped: ReasoningDisplayPart[] = []
  let remaining = MAX_REASONING_TOTAL_CHARS

  for (const part of parts) {
    if (remaining <= 0) break
    const result = capReasoningText(part.content, Math.min(MAX_REASONING_PART_CHARS, remaining))
    if (!result.content) continue
    capped.push({
      ...part,
      content: result.content,
      truncated: part.truncated || result.truncated || undefined
    })
    remaining -= result.content.length
  }

  return capped
}

export function serializeReasoningParts(parts: ReasoningDisplayPart[]): string | undefined {
  const capped = capReasoningParts(parts)
  return capped.length > 0 ? JSON.stringify(capped) : undefined
}

export function parseReasoningParts(
  serialized: string | null | undefined,
  legacyReasoning?: string | null
): ReasoningDisplayPart[] {
  if (serialized) {
    try {
      const parsed = JSON.parse(serialized)
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (part): part is ReasoningDisplayPart =>
            typeof part?.id === 'string' &&
            typeof part?.step === 'number' &&
            typeof part?.kind === 'string' &&
            typeof part?.content === 'string'
        )
      }
    } catch {
      // Fall back to the legacy text column below.
    }
  }

  const content = legacyReasoning?.trim()
  return content ? [{ id: 'legacy-reasoning', step: 0, kind: 'provider_reasoning', content }] : []
}
