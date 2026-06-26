import type { Message, ToolDefinition } from '../../providers/types'
import { tokenManager } from '../../services/token-manager'

/**
 * Trims oldest context while keeping assistant tool calls adjacent to their results.
 *
 * Drop order:
 * 1. Old tool results that are exact content-hash duplicates of a newer read.
 * 2. Old assistant+tool pairs from the front, preserving the last user message.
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
  const argPruned = pruneOlderToolCallArgs(messages)
  const pruned = pruneOlderToolResults(argPruned)
  const trimmed = [...pruned]

  // Find the index of the last user message so we never drop it.
  const lastUserIdx = (() => {
    for (let i = trimmed.length - 1; i >= 0; i--) {
      if (trimmed[i].role === 'user') return i
    }
    return -1
  })()

  // Minimum safe survivors: keep at least the last user message + one assistant turn.
  const minSurvivorCount = lastUserIdx >= 0 ? trimmed.length - lastUserIdx : 1

  while (
    trimmed.length > minSurvivorCount &&
    tokenManager.estimateRequestTokens({ system: systemPrompt, messages: trimmed, tools }) > budget
  ) {
    const first = trimmed[0]
    // Never drop the last user message or anything after it.
    if (lastUserIdx >= 0 && trimmed.indexOf(first) >= lastUserIdx) break

    if (first.role === 'assistant' && first.toolCalls?.length && trimmed[1]?.role === 'tool') {
      trimmed.splice(0, 2)
      continue
    }
    trimmed.shift()
  }
  return trimmed
}

const OLD_TOOL_RESULT_MAX_CHARS = 1000

/**
 * Prunes older tool result messages to reduce context size.
 *
 * Two passes:
 * 1. Content-hash dedup — if a tool result's hash already appears in a newer
 *    tool message (identical re-read), replace it with a minimal stub. This
 *    eliminates token cost from agents that read the same file multiple times.
 * 2. Char cap — older results (everything except the most recent tool message)
 *    are truncated to OLD_TOOL_RESULT_MAX_CHARS, preferring to truncate a
 *    `content` field so structural metadata survives.
 */
export function pruneOlderToolResults(messages: Message[]): Message[] {
  // Collect indices of tool messages (newest last).
  const toolMsgIndices: number[] = []
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === 'tool') toolMsgIndices.push(i)
  }

  if (toolMsgIndices.length === 0) return messages

  const lastToolMsgIdx = toolMsgIndices[toolMsgIndices.length - 1]

  // Returns the set of content hashes present in tool messages AFTER fromIdx.
  // Used to detect duplicate reads: an older result with the same hash as a
  // newer one carries no new information and can be stubbed out.
  const hashesFromIndex = (fromIdx: number): Set<string> => {
    const seen = new Set<string>()
    for (let i = fromIdx + 1; i < messages.length; i++) {
      const m = messages[i]
      if (m.role !== 'tool' || !m.toolResults) continue
      for (const tr of m.toolResults) {
        if (tr.contentHash) seen.add(tr.contentHash)
      }
    }
    return seen
  }

  return messages.map((msg, idx) => {
    if (msg.role !== 'tool' || idx === lastToolMsgIdx) return msg
    if (!msg.toolResults || msg.toolResults.length === 0) return msg

    const toolMsgIdxInList = toolMsgIndices.indexOf(idx)
    const stepsFromEnd = toolMsgIndices.length - 1 - toolMsgIdxInList
    const maxChars = stepsFromEnd < 3 ? 3000 : OLD_TOOL_RESULT_MAX_CHARS

    // Hashes seen in messages after this one (for dedup).
    const newerHashes = hashesFromIndex(idx)

    const prunedToolResults = msg.toolResults.map((tr) => {
      const result = tr.result
      if (!result) return tr

      // Dedup: if this exact read appears in a later step, stub it out entirely.
      if (tr.contentHash && newerHashes.has(tr.contentHash)) {
        return {
          ...tr,
          result: {
            deduplicated: true,
            note: `Duplicate read — identical result available in a later step. Skipped to save tokens.`
          }
        }
      }

      // Already truncated — skip re-truncation.
      if (typeof result === 'object' && result !== null && (result as any).truncated) {
        return tr
      }

      const serialized = JSON.stringify(result)
      if (serialized.length <= maxChars) return tr

      // Truncate content field preferentially to preserve structural metadata.
      if (
        typeof result === 'object' &&
        result !== null &&
        typeof (result as any).content === 'string'
      ) {
        const content = (result as any).content
        if (content.length > maxChars) {
          return {
            ...tr,
            result: {
              ...(result as any),
              content:
                content.slice(0, maxChars) + '\n...[old tool result truncated to save tokens]',
              truncated: true
            }
          }
        }
      }

      return {
        ...tr,
        result: {
          truncated: true,
          originalChars: serialized.length,
          preview: serialized.slice(0, maxChars) + '\n...[old tool result truncated to save tokens]'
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
