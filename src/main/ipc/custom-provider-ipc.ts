import { ipcMain } from 'electron'
import { saveApiKey } from '../safe-storage'
import { customModelService } from '../services/custom-model-service'
import { customProviderService } from '../services/custom-provider-service'
import { OpenAICompatibleProvider } from '../providers/openai-compatible-provider'
import { providerGateway } from '../providers/provider-gateway'
import { modelService } from '../services/model-service'

export function registerCustomProviderIpcHandlers(): void {
  ipcMain.handle('custom-provider:add', async (_, { id, name, baseUrl, models }) => {
    try {
      const provider = customProviderService.addCustomProvider(id, name, baseUrl)
      providerGateway.registerProvider(new OpenAICompatibleProvider(provider))

      if (Array.isArray(models)) {
        for (const m of models) {
          customModelService.addCustomModel(
            m.modelId,
            m.displayName || m.modelId,
            provider.id,
            m.capabilities || [],
            m.contextWindow || 128000,
            m.maxOutput || 8000
          )
        }
      }

      modelService.clearCache()
      return { success: true, provider }
    } catch (error: unknown) {
      console.error('Add custom provider error:', error)
      throw error
    }
  })

  ipcMain.handle('custom-provider:update', async (_, { id, name, baseUrl, models }) => {
    try {
      const success = customProviderService.updateCustomProvider(id, name, baseUrl)
      const provider = customProviderService.getCustomProvider(id)
      if (provider) {
        providerGateway.registerProvider(new OpenAICompatibleProvider(provider))
      }

      // Sync models: remove existing, then insert new
      customModelService.removeCustomModelsByProvider(id)
      if (Array.isArray(models)) {
        for (const m of models) {
          customModelService.addCustomModel(
            m.modelId,
            m.displayName || m.modelId,
            id,
            m.capabilities || [],
            m.contextWindow || 128000,
            m.maxOutput || 8000
          )
        }
      }

      modelService.clearCache()
      return { success, provider }
    } catch (error: unknown) {
      console.error('Update custom provider error:', error)
      throw error
    }
  })

  ipcMain.handle('custom-provider:remove', async (_, { id }) => {
    try {
      const success = customProviderService.removeCustomProvider(id)
      if (success) {
        customModelService.removeCustomModelsByProvider(id)
        saveApiKey('', `${id}-api-key`)
        providerGateway.unregisterProvider(id)
        modelService.clearCache()
      }
      return { success }
    } catch (error: unknown) {
      console.error('Remove custom provider error:', error)
      throw error
    }
  })

  ipcMain.handle('custom-provider:list', async () => {
    try {
      return { success: true, providers: customProviderService.listCustomProviders() }
    } catch (error: unknown) {
      console.error('List custom providers error:', error)
      throw error
    }
  })
}
