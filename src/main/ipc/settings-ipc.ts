import { ipcMain } from 'electron'
import db from '../db'
import { getApiKey, saveApiKey } from '../safe-storage'
import { customModelService } from '../services/custom-model-service'

export function registerSettingsIpcHandlers(): void {
  ipcMain.handle('settings:get-api-key', async (_, keyName = 'gemini-api-key') =>
    getApiKey(keyName)
  )

  ipcMain.handle('settings:set-api-key', async (_, key, keyName = 'gemini-api-key') =>
    saveApiKey(key, keyName)
  )

  ipcMain.handle('settings:test-api-key', async (_, providerId: string, key: string) => {
    if (!key || !key.trim()) {
      return { success: false, message: 'API Key is required.' }
    }

    try {
      const providerUrls: Record<
        string,
        { url: string; model: string; headers?: Record<string, string> }
      > = {
        agentrouter: {
          url: 'https://agentrouter.org/v1/chat/completions',
          model: 'glm-5.1',
          headers: {
            Originator: 'codex_cli_rs',
            'User-Agent': 'codex_cli_rs/0.101.0 (Mac OS 26.0.1; arm64) Apple_Terminal/464',
            Version: '0.101.0'
          }
        },
        openrouter: {
          url: 'https://openrouter.ai/api/v1/chat/completions',
          model: '__from_db__'
        },
        openai: {
          url: 'https://api.openai.com/v1/chat/completions',
          model: 'gpt-4o-mini'
        },
        exa: {
          url: 'https://api.exa.ai/search',
          model: 'search'
        },
        opencode: {
          url: 'https://opencode.ai/zen/v1/chat/completions',
          model: '__from_db__'
        },
        gemini: {
          url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
          model: 'gemini-2.5-flash'
        }
      }

      const conf = providerUrls[providerId]
      if (!conf) {
        return {
          success: false,
          message: `Provider "${providerId}" does not support API key testing.`
        }
      }

      let model = conf.model
      if (model === '__from_db__') {
        const customModels = customModelService
          .listCustomModels()
          .filter((m) => m.provider === providerId)
        if (customModels.length === 0) {
          const name = providerId === 'opencode' ? 'OpenCode' : 'OpenRouter'
          return {
            success: false,
            message: `Please add at least one model for ${name} in Custom Models before testing.`
          }
        }
        model = customModels[0].model_id
      }

      const extraHeaders: Record<string, string> = conf.headers || {}
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...extraHeaders
      }

      let url = conf.url
      const isGemini = providerId === 'gemini'
      const isExa = providerId === 'exa'
      if (isGemini) {
        url = `${conf.url}?key=${encodeURIComponent(key)}`
      } else {
        headers['Authorization'] = `Bearer ${key}`
        headers['x-api-key'] = key
      }

      const body: Record<string, unknown> = isGemini
        ? { contents: [{ parts: [{ text: 'p' }] }] }
        : isExa
          ? { query: 'test connection', numResults: 1 }
          : {
              model,
              messages: [{ role: 'user', content: 'p' }],
              max_tokens: 1
            }

      const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      })

      if (response.ok) {
        return { success: true, message: 'Connection successful! API key is valid.' }
      }

      const errorText = await response.text().catch(() => '')
      return {
        success: false,
        message:
          errorText.length > 200
            ? `HTTP ${response.status}: Invalid API key.`
            : `HTTP ${response.status}: ${errorText}`
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error'
      return { success: false, message: msg }
    }
  })

  ipcMain.handle('settings:get-setting', async (_, key) => {
    try {
      const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
        | { value: string }
        | undefined
      return row ? row.value : null
    } catch (error) {
      console.error(`Failed to get setting ${key}:`, error)
      return null
    }
  })

  ipcMain.handle('settings:set-setting', async (_, key, value) => {
    try {
      db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, value)
      return { success: true }
    } catch (error) {
      console.error(`Failed to set setting ${key}:`, error)
      throw error
    }
  })
}
