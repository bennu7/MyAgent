export type AgentStoppedReason = 'completed' | 'max_steps' | 'web_limit' | 'duplicate_loop'

const DEFAULT_MAX_AGENT_STEPS = 50
const MIN_MAX_AGENT_STEPS = 1
const MAX_MAX_AGENT_STEPS = 100

/**
 * Normalizes input value for agent execution max steps.
 */
export function resolveMaxAgentSteps(value: unknown): number {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_AGENT_STEPS
  return Math.min(MAX_MAX_AGENT_STEPS, Math.max(MIN_MAX_AGENT_STEPS, Math.floor(parsed)))
}

interface WrapUpMessageInput {
  useEnglish: boolean
  maxSteps?: number
}

/**
 * Returns localized instruction message when maximum execution steps are reached.
 */
export function buildMaxStepsWrapUpMessage({ useEnglish, maxSteps }: WrapUpMessageInput): string {
  if (useEnglish) {
    return (
      `Maximum tool steps reached (${maxSteps}). ` +
      'Summarize what you found so far and answer the user. Do not request or use any more tools.'
    )
  }
  return (
    `Batas maksimum tool steps tercapai (${maxSteps}). ` +
    'Ringkas temuan sejauh ini dan jawab user. Jangan minta atau gunakan tool lagi.'
  )
}

/**
 * Returns localized instruction message when web research budget limit is exhausted.
 */
export function buildWebLimitWrapUpMessage({ useEnglish }: WrapUpMessageInput): string {
  if (useEnglish) {
    return (
      'The web research budget has been exhausted for this turn. ' +
      'Answer the user with the evidence you already collected. Do not request any more web tools.'
    )
  }
  return (
    'Budget riset web untuk turn ini sudah habis. ' +
    'Jawab user memakai bukti yang sudah terkumpul. Jangan minta tool web lagi.'
  )
}

/**
 * Returns localized instruction message directing final synthesis based on collected web research.
 */
export function buildWebSynthesisWrapUpMessage({ useEnglish }: WrapUpMessageInput): string {
  if (useEnglish) {
    return (
      'Use the web evidence you already collected and answer the user directly. ' +
      'Do not request any more tools.'
    )
  }
  return (
    'Gunakan bukti web yang sudah terkumpul lalu jawab user secara langsung. ' +
    'Jangan minta tool lagi.'
  )
}

/**
 * Returns localized instruction message when the agent repeatedly issued duplicate
 * tool calls and the loop was force-stopped to prevent burning the step budget.
 */
export function buildDuplicateLoopWrapUpMessage({ useEnglish }: WrapUpMessageInput): string {
  if (useEnglish) {
    return (
      'You repeatedly requested duplicate tool calls with no new information. ' +
      'Stop calling tools now and answer the user directly using the findings you already have. ' +
      'Do not emit tool-call markup, XML, DSML, JSON tool requests, or promises to perform future edits. ' +
      'If no write succeeded, clearly state that the requested implementation was not completed.'
    )
  }
  return (
    'Anda berulang kali meminta tool call duplikat tanpa informasi baru. ' +
    'Hentikan pemanggilan tool dan jawab user secara langsung memakai temuan yang sudah ada. ' +
    'Jangan keluarkan markup tool-call, XML, DSML, JSON permintaan tool, atau janji akan mengedit nanti. ' +
    'Jika belum ada write yang berhasil, nyatakan dengan jelas bahwa implementasi belum selesai.'
  )
}

interface EmptyResponseFallbackInput {
  stoppedReason: AgentStoppedReason
  steps: number
  maxSteps: number
}

/**
 * Returns a fallback message if the agent completes execution without returning content.
 */
export function buildEmptyResponseFallback({
  stoppedReason,
  steps,
  maxSteps
}: EmptyResponseFallbackInput): string {
  if (stoppedReason === 'max_steps') {
    return `Reached maximum tool steps (${steps}/${maxSteps}). The agent was interrupted before finishing.`
  }
  if (stoppedReason === 'web_limit') {
    return 'The web research budget was exhausted before the agent produced a final answer.'
  }
  if (stoppedReason === 'duplicate_loop') {
    return 'The agent was stopped after repeated duplicate tool calls and produced no final answer.'
  }
  return 'The agent finished without a text response.'
}
