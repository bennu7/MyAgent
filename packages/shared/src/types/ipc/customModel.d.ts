export interface CustomModelIpc {
  customModel: {
    add: (params: {
      modelId: string
      displayName: string
      host?: string
      capabilities?: string[]
      contextWindow?: number
      maxOutput?: number
    }) => Promise<{ success: boolean; model: unknown }>
    update: (params: {
      modelId: string
      displayName: string
      capabilities?: string[]
      contextWindow?: number
      maxOutput?: number
    }) => Promise<{ success: boolean }>
    remove: (modelId: string) => Promise<{ success: boolean }>
    list: () => Promise<{ success: boolean; models: unknown[] }>
  }
}
