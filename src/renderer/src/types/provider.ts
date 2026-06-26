/** Model metadata returned by provider gateways (Gemini, OpenRouter, etc.). */
export interface ProviderModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  provider?: string
  providerName?: string
  contextWindow?: number
  maxOutput?: number
}

/** Provider configuration stored in SQLite and exposed to the renderer. */
export interface ProviderConfig {
  id: string
  name: string
  apiKey: string | null
  kind: 'llm' | 'search' | 'mcp'
  enabled?: boolean
  description?: string
  base_url?: string
}
