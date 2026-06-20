import type { Message, ToolDefinition } from '../../providers/types'
import { tokenManager } from '../../services/token-manager'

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
  // Compress large tool-call args from earlier assistant turns, then prune older
  // tool results. Both steps mirror each other but target different message parts:
  // args live on assistant messages, results on tool messages. Closing this
  // asymmetry is the main lever for cutting repeat cost on editFile/createFile.
  const argPruned = pruneOlderToolCallArgs(messages)
  const pruned = pruneOlderToolResults(argPruned)
  const trimmed = [...pruned]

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

/**
 * Truncates results of older tool messages (excluding the most recent tool message)
 * to a maximum character limit (default 1000) to optimize token usage.
 */
export function pruneOlderToolResults(messages: Message[]): Message[] {
  // Find the index of the last tool message
  let lastToolMsgIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'tool') {
      lastToolMsgIdx = i
      break
    }
  }

  if (lastToolMsgIdx === -1) {
    return messages
  }

  const OLD_TOOL_RESULT_MAX_CHARS = 1000

  return messages.map((msg, idx) => {
    if (msg.role !== 'tool' || idx === lastToolMsgIdx) {
      return msg
    }

    // This is an older tool message. Let's prune its results.
    if (!msg.toolResults || msg.toolResults.length === 0) {
      return msg
    }

    const prunedToolResults = msg.toolResults.map((tr) => {
      const result = tr.result
      if (!result) return tr

      // Check if it's already truncated
      if (typeof result === 'object' && result !== null && (result as any).truncated) {
        return tr
      }

      const serialized = JSON.stringify(result)
      if (serialized.length <= OLD_TOOL_RESULT_MAX_CHARS) {
        return tr
      }

      // If it's a file read result with a 'content' field, truncate just the 'content'
      if (
        typeof result === 'object' &&
        result !== null &&
        typeof (result as any).content === 'string'
      ) {
        const content = (result as any).content
        if (content.length > OLD_TOOL_RESULT_MAX_CHARS) {
          return {
            ...tr,
            result: {
              ...(result as any),
              content:
                content.slice(0, OLD_TOOL_RESULT_MAX_CHARS) +
                '\n...[old tool result truncated to save tokens]',
              truncated: true
            }
          }
        }
      }

      // Otherwise, generic truncation of the whole result object
      return {
        ...tr,
        result: {
          truncated: true,
          originalChars: serialized.length,
          preview:
            serialized.slice(0, OLD_TOOL_RESULT_MAX_CHARS) +
            '\n...[old tool result truncated to save tokens]'
        }
      }
    })

    return {
      ...msg,
      toolResults: prunedToolResults,
      content: JSON.stringify(prunedToolResults)
    }
  })
}

const OLD_TOOL_ARGS_MAX_CHARS = 5000
const COMPRESSIBLE_ARG_KEYS = ['content', 'new_str', 'old_str', 'anchor_str', 'command']

/**
 * Compresses oversized tool-call arguments of older assistant messages.
 *
 * This mirrors `pruneOlderToolResults` but targets `assistant.toolCalls[*].args`:
 * historically, old tool RESULTS were pruned to 1000 chars while tool ARGS (e.g.
 * the full `content` of an editFile) were resent verbatim on every subsequent
 * step and rehydrated from the DB on every new turn. That asymmetry was the
 * dominant source of token waste during file-edit loops.
 *
 * Only the large write-tool string fields are summarized; small args, other tool
 * types, and the most recent assistant message are left untouched. Compression
 * happens in-memory only — the persisted `tool_calls.tool_args` stays intact.
 */
export function pruneOlderToolCallArgs(messages: Message[]): Message[] {
  let lastAssistantWithToolsIdx = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant' && messages[i].toolCalls?.length) {
      lastAssistantWithToolsIdx = i
      break
    }
  }
  if (lastAssistantWithToolsIdx === -1) return messages

  return messages.map((msg, idx) => {
    if (msg.role !== 'assistant' || idx === lastAssistantWithToolsIdx || !msg.toolCalls?.length) {
      return msg
    }

    let changed = false
    const prunedCalls = msg.toolCalls.map((tc) => {
      const args = tc.args
      if (!args || typeof args !== 'object') return tc

      const newArgs: Record<string, unknown> = { ...args }
      let callChanged = false
      for (const key of COMPRESSIBLE_ARG_KEYS) {
        const val = newArgs[key]
        if (typeof val === 'string' && val.length > OLD_TOOL_ARGS_MAX_CHARS) {
          const lineCount = val.split('\n').length
          newArgs[key] =
            `[compressed by context budget: ${val.length} chars, ${lineCount} lines — full value retained in tool_calls DB]`
          callChanged = true
        }
      }
      if (!callChanged) return tc
      changed = true
      return { ...tc, args: newArgs }
    })

    if (!changed) return msg
    return { ...msg, toolCalls: prunedCalls }
  })
}
