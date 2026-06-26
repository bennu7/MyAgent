import { ipcMain } from 'electron'
import { customModelService } from '../services/custom-model-service'
import { providerGateway } from '../providers/provider-gateway'
import { modelService } from '../services/model-service'

export function registerCustomModelIpcHandlers(): void {
  ipcMain.handle(
    'custom-model:add',
    async (
      _,
      {
        modelId,
        displayName,
        provider = 'provider-not-set',
        capabilities = [],
        contextWindow = 128000
      }
    ) => {
      try {
        const model = customModelService.addCustomModel(
          modelId,
          displayName,
          provider,
          capabilities,
          contextWindow
        )
        providerGateway.setModelProviderMapping(modelId, provider)
        modelService.clearCache()
        return { success: true, model }
      } catch (error: unknown) {
        console.error('Add custom model error:', error)
        throw error
      }
    }
  )

  ipcMain.handle('custom-model:remove', async (_, { modelId }) => {
    try {
      const success = customModelService.removeCustomModel(modelId)
      if (success) {
        modelService.clearCache()
      }
      return { success }
    } catch (error: unknown) {
      console.error('Remove custom model error:', error)
      throw error
    }
  })

  ipcMain.handle(
    'custom-model:update',
    async (_, { modelId, displayName, capabilities = [], contextWindow = 128000 }) => {
      try {
        const success = customModelService.updateCustomModel(
          modelId,
          displayName,
          capabilities,
          contextWindow
        )
        if (success) {
          modelService.clearCache()
        }
        return { success }
      } catch (error: unknown) {
        console.error('Update custom model error:', error)
        throw error
      }
    }
  )

  ipcMain.handle('custom-model:list', async () => {
    try {
      const models = customModelService.listCustomModels()
      return { success: true, models }
    } catch (error: unknown) {
      console.error('List custom models error:', error)
      throw error
    }
  })
}
