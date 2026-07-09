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
        host = 'host-not-set',
        capabilities = [],
        contextWindow = 128000,
        maxOutput = 8000
      }
    ) => {
      try {
        const model = customModelService.addCustomModel(
          modelId,
          displayName,
          host,
          capabilities,
          contextWindow,
          maxOutput
        )
        providerGateway.setModelProviderMapping(modelId, host)
        modelService.clearCache()
        return { success: true, model }
      } catch (error: unknown) {
        console.error('Add custom model error:', error)
        return { success: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle('custom-model:remove', async (_, modelId: string) => {
    try {
      const success = customModelService.removeCustomModel(modelId)
      if (success) {
        providerGateway.removeModelProviderMapping(modelId)
        modelService.clearCache()
      }
      return { success }
    } catch (error: unknown) {
      console.error('Remove custom model error:', error)
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle(
    'custom-model:update',
    async (
      _,
      { modelId, displayName, capabilities = [], contextWindow = 128000, maxOutput = 8000 }
    ) => {
      try {
        const success = customModelService.updateCustomModel(
          modelId,
          displayName,
          capabilities,
          contextWindow,
          maxOutput
        )
        if (success) {
          modelService.clearCache()
        }
        return { success }
      } catch (error: unknown) {
        console.error('Update custom model error:', error)
        return { success: false, error: error instanceof Error ? error.message : String(error) }
      }
    }
  )

  ipcMain.handle('custom-model:list', async () => {
    try {
      const models = customModelService.listCustomModels()
      return { success: true, models }
    } catch (error: unknown) {
      console.error('List custom models error:', error)
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        models: []
      }
    }
  })
}
