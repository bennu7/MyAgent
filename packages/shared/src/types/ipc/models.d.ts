import type { GeminiModel } from './shared'

export interface ModelsIpc {
  models: {
    list: () => Promise<{ success: boolean; models: GeminiModel[] }>
  }
}
