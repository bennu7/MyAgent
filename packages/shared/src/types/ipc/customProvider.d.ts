export interface CustomProviderIpc {
  customProvider: {
    add: (params: {
      id: string
      name: string
      baseUrl: string
      models: Array<{
        modelId: string
        displayName: string
        capabilities?: string[]
        contextWindow?: number
        maxOutput?: number
      }>
    }) => Promise<{
      success: boolean
      provider: { id: string; name: string; base_url: string; created_at: string }
    }>
    update: (params: {
      id: string
      name: string
      baseUrl: string
      models: Array<{
        modelId: string
        displayName: string
        capabilities?: string[]
        contextWindow?: number
        maxOutput?: number
      }>
    }) => Promise<{
      success: boolean
      provider: { id: string; name: string; base_url: string; created_at: string } | null
    }>
    remove: (id: string) => Promise<{ success: boolean }>
    list: () => Promise<{
      success: boolean
      providers: Array<{ id: string; name: string; base_url: string; created_at: string }>
    }>
  }
}
