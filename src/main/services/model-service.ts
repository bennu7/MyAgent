import { providerGateway } from '../providers/provider-gateway'
import { getApiKey } from '../safe-storage'

export class ModelService {
  private _cachedPromise: Promise<any> | null = null
  private _cachedAt: number = 0
  private _cacheTtlMs = 30_000 // 30 seconds

  async listModels(): Promise<any> {
    // Return cached result if fresh enough (prevents duplicate IPC calls)
    if (this._cachedPromise && Date.now() - this._cachedAt < this._cacheTtlMs) {
      return this._cachedPromise
    }

    this._cachedPromise = this._fetchModels()
    this._cachedAt = Date.now()
    return this._cachedPromise
  }

  /**
   * Clears the models cache to force a fresh fetch from providers next time.
   */
  clearCache(): void {
    this._cachedPromise = null
    this._cachedAt = 0
  }

  private async _fetchModels(): Promise<any> {
    const allModels: Array<any> = []

    const providers = providerGateway.listProviders().filter((p) => {
      return !!getApiKey(`${p.id}-api-key`)
    })

    const breakdown: string[] = []

    for (const provider of providers) {
      try {
        const models = await provider.listModels()
        breakdown.push(`${provider.id}=${models.length}`)
        models.forEach((m) => {
          providerGateway.setModelProviderMapping(m.id, provider.id)
          allModels.push({
            ...m,
            provider: provider.id,
            providerName: provider.name
          })
        })
      } catch (error) {
        console.error(`[models] Failed to fetch from ${provider.id}:`, error)
      }
    }

    if (allModels.length > 0) {
      console.log(`[models] Loaded ${allModels.length} models (${breakdown.join(', ')})`)
    }

    return { success: true, models: allModels }
  }
}

export const modelService = new ModelService()
