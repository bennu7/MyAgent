import { ipcMain } from 'electron'
import {
  tokenUsageService,
  type TokenUsageFilters,
  type ModelProviderTokenUsage
} from '../services/token-usage-service'

type Granularity = 'hour' | 'day' | 'week' | 'month'

const ALLOWED_GRANULARITIES: Granularity[] = ['hour', 'day', 'week', 'month']

function parseGranularity(payload: unknown): Granularity {
  const p = payload as Record<string, unknown> | null
  const raw = p && typeof p.granularity === 'string' ? p.granularity : 'day'
  return ALLOWED_GRANULARITIES.includes(raw as Granularity) ? (raw as Granularity) : 'day'
}

function normalizeFilters(payload: unknown): TokenUsageFilters {
  const filters: TokenUsageFilters = {}
  if (!payload || typeof payload !== 'object') return filters

  const p = payload as Record<string, unknown>
  if (typeof p.startDate === 'string' && p.startDate) filters.startDate = p.startDate
  if (typeof p.endDate === 'string' && p.endDate) filters.endDate = p.endDate
  if (typeof p.projectId === 'string' && p.projectId) filters.projectId = p.projectId
  if (typeof p.limit === 'number' && Number.isFinite(p.limit)) filters.limit = p.limit

  return filters
}

export function registerTokenUsageIpcHandlers(): void {
  ipcMain.handle('token-usage:summary', async (_, payload) => {
    try {
      const result = tokenUsageService.getSummary(normalizeFilters(payload))
      return { success: true, data: result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load token usage summary'
      console.error('token-usage:summary error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:by-project', async (_, payload) => {
    try {
      const result = tokenUsageService.getProjectBreakdown(normalizeFilters(payload))
      return { success: true, data: result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load project token usage'
      console.error('token-usage:by-project error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:by-session', async (_, payload) => {
    try {
      const result = tokenUsageService.getSessionBreakdown(normalizeFilters(payload))
      return { success: true, data: result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load session token usage'
      console.error('token-usage:by-session error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:daily', async (_, payload) => {
    try {
      const result = tokenUsageService.getDailyUsage(
        normalizeFilters(payload),
        parseGranularity(payload)
      )
      return { success: true, data: result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load daily token usage'
      console.error('token-usage:daily error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:by-model', async (_, payload) => {
    try {
      const result = tokenUsageService.getModelBreakdown(normalizeFilters(payload))
      return { success: true, data: result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load model token usage'
      console.error('token-usage:by-model error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:by-provider', async (_, payload) => {
    try {
      const result = tokenUsageService.getProviderBreakdown(normalizeFilters(payload))
      return { success: true, data: result }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load provider token usage'
      console.error('token-usage:by-provider error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:by-model-provider', async (_, payload) => {
    try {
      const result: ModelProviderTokenUsage[] = tokenUsageService.getModelProviderBreakdown(
        normalizeFilters(payload)
      )
      return { success: true, data: result }
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to load model+provider token usage'
      console.error('token-usage:by-model-provider error:', error)
      return { success: false, error: message }
    }
  })

  ipcMain.handle('token-usage:daily-by-model', async (_, payload) => {
    try {
      const filters = normalizeFilters(payload)
      const granularity = parseGranularity(payload)
      const result = tokenUsageService.getDailyByModelBreakdown(filters, granularity)
      return { success: true, data: result }
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Failed to load daily by-model token usage'
      console.error('token-usage:daily-by-model error:', error)
      return { success: false, error: message }
    }
  })
}
