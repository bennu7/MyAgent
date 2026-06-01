import { providerGateway } from '../providers/provider-gateway'
import { getApiKey } from '../safe-storage'

export class ModelService {
  async listModels(): Promise<any> {
    const allModels: Array<any> = []

    // Only fetch from providers with active API keys
    for (const provider of providerGateway.listProviders()) {
      const apiKey = getApiKey(`${provider.id}-api-key`)
      if (apiKey) {
        try {
          console.log(`Fetching models from ${provider.id}...`)
          const models = await provider.listModels()
          console.log(`Found ${models.length} models from ${provider.id}`)
          // Add provider field to each model
          models.forEach((m) => {
            providerGateway.setModelProviderMapping(m.id, provider.id)
            allModels.push({
              ...m,
              provider: provider.id,
              providerName: provider.name
            })
          })
        } catch (error) {
          console.error(`Error fetching models from ${provider.id}:`, error)
        }
      }
    }

    console.log(`Total models returned: ${allModels.length}`)
    return { success: true, models: allModels }
  }
}

export const modelService = new ModelService()
