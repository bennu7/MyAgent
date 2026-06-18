import db from '../db'
import { resolveSearchReadQuota } from './search-read-quota'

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
