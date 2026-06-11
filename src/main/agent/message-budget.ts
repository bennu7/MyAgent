import type { Message, ToolDefinition } from '../providers/types'
import { tokenManager } from '../services/token-manager'

/**
 * Trims oldest context while keeping assistant tool calls adjacent to their results.
 *
 * Provider reasoning continuation metadata is part of the token estimate and is
 * removed with its assistant/tool pair to avoid sending orphan tool results.
 */
export function trimMessagesToBudget(
  messages: Message[],
  systemPrompt: string,
  tools: ToolDefinition[],
  budget: number
): Message[] {
  const trimmed = [...messages]
  while (
    trimmed.length > 1 &&
    tokenManager.estimateRequestTokens({ system: systemPrompt, messages: trimmed, tools }) > budget
  ) {
    const first = trimmed[0]
    if (first.role === 'assistant' && first.toolCalls?.length && trimmed[1]?.role === 'tool') {
      trimmed.splice(0, 2)
      continue
    }
    trimmed.shift()
  }
  return trimmed
}
