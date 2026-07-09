import { ipcMain } from 'electron'
import db from '../db'
import { modelService } from '../services/model-service'
import { conversationService, type ConversationRow } from '../services/conversation-service'
import { OUTPUT_TOKEN_RESERVE, tokenManager } from '../services/token-manager'
import { providerGateway } from '../providers/provider-gateway'
import { toolRegistry } from '../tools/tool-registry'
import type { Message } from '../providers/types'

interface RegisterModelIpcHandlersDeps {
  buildSystemPrompt: (
    projectId?: string,
    providerId?: string
  ) => {
    systemPrompt: string
    projectPath: string | null
  }
  rehydrateHistory: (history: ConversationRow[]) => Message[]
  loadAvailableModels: () => Promise<any[]>
}

export function registerModelIpcHandlers(deps: RegisterModelIpcHandlersDeps): void {
  const { buildSystemPrompt, rehydrateHistory, loadAvailableModels } = deps

  ipcMain.handle('models:list', async () => {
    try {
      return await modelService.listModels()
    } catch (error: unknown) {
      console.error('[models:list] Error:', error)
      throw error
    }
  })

  ipcMain.handle('token:get-session-base-size', async (_, { sessionId, model }) => {
    const sessionRow = db
      .prepare('SELECT project_id FROM chat_sessions WHERE id = ?')
      .get(sessionId) as { project_id: string } | undefined
    const projectId = sessionRow?.project_id
    const providerId = providerGateway.getProviderIdForModel(model)
    const { systemPrompt } = buildSystemPrompt(projectId, providerId ?? undefined)
    const history = sessionId ? conversationService.loadHistory(sessionId, 100) : []
    const messages = rehydrateHistory(history)
    const tools = toolRegistry.list()
    const availableModels = await loadAvailableModels()
    // `model` may arrive as a composite "providerId:modelId" key (used to disambiguate
    // custom providers with colliding model IDs). Strip the prefix before looking up
    // context/output limits, otherwise the lookup misses and silently falls back to
    // generic defaults (128k / 8k) even when the user configured custom values.
    const cleanModel = providerGateway.cleanModelId(model)
    const contextLimit = tokenManager.getModelContextLimit(cleanModel, availableModels)
    const maxOutputLimit = tokenManager.getModelMaxOutputLimit(cleanModel, availableModels)
    const baseTokens = tokenManager.estimateRequestTokens({ system: systemPrompt, messages, tools })

    return {
      success: true,
      baseTokens,
      contextLimit,
      maxOutputLimit,
      budget: tokenManager.getTokenBudget(contextLimit),
      autoCompactTriggerBudget: tokenManager.getAutoCompactTriggerBudget(contextLimit),
      autoCompactTargetBudget: tokenManager.getAutoCompactTargetBudget(contextLimit),
      manualCompactTargetBudget: tokenManager.getManualCompactTargetBudget(contextLimit),
      reserve: OUTPUT_TOKEN_RESERVE
    }
  })

  ipcMain.handle('token:estimate', async (_, text: string) => ({
    success: true,
    tokens: tokenManager.estimateTokens(text || '')
  }))
}
