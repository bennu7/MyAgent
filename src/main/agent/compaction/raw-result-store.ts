/**
 * In-memory store for raw tool results within a single agent run.
 *
 * Results are keyed by tool call ID and live only for the duration of the run.
 * The store is attached to AgentExecutionContext and discarded when the run ends.
 *
 * No cross-run persistence — this is intentionally ephemeral to avoid stale
 * data issues and keep the MVP scope bounded.
 */

import type { RawResultEntry } from './compact-types'

/**
 * Builds a stable key for a raw result entry.
 *
 * Uses the tool call ID which is unique per tool call within a run.
 */
export function buildRawResultKey(toolCallId: string): string {
  return toolCallId
}

/**
 * Stores raw tool results in-memory for the current agent run.
 *
 * Provides simple get/store/has/size operations. No eviction, no persistence,
 * no cross-run leaking. The store is created fresh per run in preparer.ts
 * and attached to AgentExecutionContext.rawResults.
 */
export class RawResultStore {
  private readonly entries = new Map<string, RawResultEntry>()

  /**
   * Stores a raw tool result.
   *
   * @param toolCallId - The unique tool call ID from the model request.
   * @param toolName - The tool name (e.g. 'searchCode', 'readFile').
   * @param raw - The original tool result as returned by the handler.
   */
  store(toolCallId: string, toolName: string, raw: unknown): void {
    this.entries.set(toolCallId, {
      raw,
      storedAt: new Date().toISOString(),
      toolCallId,
      toolName
    })
  }

  /**
   * Retrieves a stored raw result by tool call ID.
   *
   * @returns The raw result entry, or undefined if not found.
   */
  get(toolCallId: string): RawResultEntry | undefined {
    return this.entries.get(toolCallId)
  }

  /**
   * Returns the raw result value directly, or undefined.
   */
  getRaw(toolCallId: string): unknown | undefined {
    return this.entries.get(toolCallId)?.raw
  }

  /**
   * Checks whether a raw result exists for the given tool call ID.
   */
  has(toolCallId: string): boolean {
    return this.entries.has(toolCallId)
  }

  /**
   * Returns the number of stored raw results.
   */
  get size(): number {
    return this.entries.size
  }

  /**
   * Returns all stored entries as an array (for debugging/telemetry).
   */
  entries_list(): RawResultEntry[] {
    return [...this.entries.values()]
  }
}
