import { create } from 'zustand'

interface SettingsState {
  apiKey: string | null | undefined // undefined = loading, null = not set, string = configured
  theme: 'dark' | 'light'
  isLoaded: boolean
  loadSettings: () => Promise<void>
  setApiKey: (key: string) => Promise<void>
  setTheme: (theme: 'dark' | 'light') => void
}

export const useSettingsStore = create<SettingsState>((set) => ({
  apiKey: undefined, // starts as undefined (loading)
  theme: 'dark',
  isLoaded: false,
  loadSettings: async () => {
    try {
      const key = await window.api.settings.getApiKey()
      set({ apiKey: key || '', isLoaded: true })
    } catch {
      set({ apiKey: '', isLoaded: true })
    }
  },
  setApiKey: async (key: string) => {
    await window.api.settings.setApiKey(key)
    set({ apiKey: key })
  },
  setTheme: (theme) => set({ theme })
}))
