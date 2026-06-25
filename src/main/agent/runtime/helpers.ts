import db from '../../db'
import { resolveSearchReadQuota } from './model-routing'

/**
 * Resolves the execution model based on auto-routing settings in SQLite database.
 * If auto-routing is enabled, it maps the prompt complexity to a recommended tier
 * and returns the user-configured model for that tier.
 */
export function resolveExecutionModel({
  model,
  prompt,
  maxStepsInput,
  dbInstance,
  isWorker = false
}: {
  model: string
  prompt: string
  maxStepsInput?: number
  dbInstance: any
  isWorker?: boolean
}): string {
  if (isWorker) {
    return model
  }
  try {
    const routeEnabledRow = dbInstance
      .prepare("SELECT value FROM app_settings WHERE key = 'auto-route-enabled'")
      .get() as { value: string } | undefined
    const autoRouteEnabled = routeEnabledRow?.value === 'true'

    if (autoRouteEnabled) {
      const quotaResolution = resolveSearchReadQuota({
        prompt,
        maxSteps: maxStepsInput || 50
      })
      const tier = quotaResolution.recommendedTier
      const targetKey = `auto-route-${tier}-model`
      const modelRow = dbInstance
        .prepare('SELECT value FROM app_settings WHERE key = ?')
        .get(targetKey) as { value: string } | undefined

      if (modelRow?.value) {
        console.log(
          `[AgentRuntime] Auto-routing active. Intent tier "${tier}" overrides model "${model}" with "${modelRow.value}"`
        )
        return modelRow.value
      }
    }
  } catch (err) {
    console.error('Failed to resolve auto-routing model:', err)
  }
  return model
}

/**
 * Triggers a desktop notification when an execution completes or fails.
 * Only triggers if notifications are enabled and the app is not focused.
 */
export async function triggerCompletionNotification(
  sessionId: string | undefined,
  success: boolean,
  isWorker: boolean
): Promise<void> {
  if (isWorker) return

  try {
    // Check if notifications are enabled in settings
    let notificationsEnabled = true
    try {
      const row = db
        .prepare("SELECT value FROM app_settings WHERE key = 'notifications-enabled'")
        .get() as { value: string } | undefined
      if (row?.value !== undefined) {
        notificationsEnabled = row.value === 'true'
      }
    } catch (dbErr) {
      console.error('Failed to query notifications-enabled setting:', dbErr)
    }

    if (!notificationsEnabled) return

    // Get BrowserWindow and Notification dynamically to avoid test load issues
    const { BrowserWindow, Notification } = await import('electron')

    if (!BrowserWindow || !Notification) {
      return
    }

    // Only notify if no application window is currently focused
    const windows = BrowserWindow.getAllWindows()
    const hasFocus = windows.some((win: any) => win.isFocused())
    if (hasFocus) return

    // Retrieve the session title
    let sessionTitle = 'Active Chat'
    if (sessionId) {
      try {
        const row = db.prepare('SELECT title FROM chat_sessions WHERE id = ?').get(sessionId) as
          | { title: string }
          | undefined
        if (row?.title) {
          sessionTitle = row.title
        }
      } catch (dbErr) {
        console.error('Failed to query session title for notification:', dbErr)
      }
    }

    // Format body text: "[Session Title] - Selesai/Gagal"
    const statusText = success ? 'Selesai' : 'Gagal'
    let bodyText = `${sessionTitle} - ${statusText}`
    if (bodyText.length > 55) {
      bodyText = bodyText.substring(0, 52) + '...'
    }

    if (Notification.isSupported()) {
      const notification = new Notification({
        title: 'MyAgent',
        body: bodyText,
        silent: false
      })
      notification.show()
    }
  } catch (err) {
    console.error('Error triggering completion notification:', err)
  }
}

export type AgentStoppedReason =
  | 'completed'
  | 'max_steps'
  | 'web_limit'
  | 'duplicate_loop'
  | 'total_tool_limit'
  | 'bounded_scope_complete'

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
      'You must clearly state that the requested work may be incomplete. Summarize completed writes/checks, list unfinished or unverified parts, and do not claim the app is fully working unless build/test commands succeeded. Do not request or use any more tools.'
    )
  }
  return (
    `Batas maksimum tool steps tercapai (${maxSteps}). ` +
    'Wajib jelaskan bahwa pekerjaan yang diminta mungkin belum lengkap. Ringkas write/check yang sudah selesai, sebutkan bagian yang belum selesai atau belum terverifikasi, dan jangan klaim aplikasi sudah berjalan penuh kecuali build/test berhasil. Jangan minta atau gunakan tool lagi.'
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

/**
 * Returns localized instruction message when the total tool budget for the run
 * has been exhausted and the model must synthesize from existing evidence.
 */
export function buildTotalToolLimitWrapUpMessage({ useEnglish }: WrapUpMessageInput): string {
  if (useEnglish) {
    return (
      'The total tool-call budget for this run has been exhausted. ' +
      'Stop calling tools and answer the user directly using the evidence you already collected.'
    )
  }
  return (
    'Batas total tool call untuk run ini sudah habis. ' +
    'Hentikan pemanggilan tool dan jawab user langsung memakai bukti yang sudah terkumpul.'
  )
}

/**
 * Returns localized instruction when explicit file targets have been fully
 * inspected and further file reads would only repeat existing evidence.
 */
export function buildBoundedScopeWrapUpMessage({ useEnglish }: WrapUpMessageInput): string {
  if (useEnglish) {
    return (
      'All explicit file targets for this question have already been inspected. ' +
      'Stop requesting tools and answer directly from the collected evidence. ' +
      'For multi-file questions, compare all explicit target files before concluding. For runtime-behavior questions, prioritize active executable logic, active assignments, configuration actually consumed by the code path, and submitted payload construction over comments, documentation text, disabled markup, or inactive examples. Inactive/commented content must not override active runtime code. ' +
      'If the source code contains a literal value or direct assignment that answers the question, answer definitively and do not use hedging words such as "likely", "probably", or "may". ' +
      'Only state uncertainty when the inspected source does not contain enough evidence, and name the missing evidence explicitly.'
    )
  }
  return (
    'Semua target file eksplisit untuk pertanyaan ini sudah diinspeksi. ' +
    'Hentikan pemanggilan tool dan jawab langsung dari bukti yang sudah terkumpul. ' +
    'Untuk pertanyaan multi-file, bandingkan semua file target eksplisit sebelum menyimpulkan. Untuk pertanyaan perilaku runtime, prioritaskan logic executable yang aktif, assignment aktif, konfigurasi yang benar-benar dikonsumsi oleh code path, dan pembentukan payload yang dikirim dibanding komentar, teks dokumentasi, markup disabled, atau contoh yang tidak aktif. Konten inactive/terkomentar tidak boleh mengalahkan kode runtime yang aktif. ' +
    'Jika source code berisi nilai literal atau assignment langsung yang menjawab pertanyaan, jawab secara definitif dan jangan gunakan kata ragu seperti "kemungkinan", "mungkin", atau "sepertinya". ' +
    'Nyatakan ketidakpastian hanya jika source yang sudah diinspeksi memang tidak cukup, dan sebutkan evidence apa yang kurang.'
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
  if (stoppedReason === 'total_tool_limit') {
    return 'The agent exhausted its total tool-call budget before producing a final answer.'
  }
  if (stoppedReason === 'bounded_scope_complete') {
    return 'The explicit file targets were inspected, but the agent produced no final answer.'
  }
  return 'The agent finished without a text response.'
}
