export interface SettingsIpc {
  settings: {
    getApiKey: (keyName?: string) => Promise<string | null>
    setApiKey: (key: string, keyName?: string) => Promise<void>
    testApiKey: (
      provider: string,
      key: string,
      customBaseUrl?: string,
      customModels?: Array<{ modelId: string }>
    ) => Promise<{ success: boolean; message: string }>
    getSetting: (key: string) => Promise<string | null>
    setSetting: (key: string, value: string) => Promise<{ success: boolean }>
  }
}
