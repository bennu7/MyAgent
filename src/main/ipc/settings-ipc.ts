import { ipcMain, nativeTheme } from 'electron'
import db from '../db'
import { getApiKey, saveApiKey } from '../safe-storage'
import { customModelService } from '../services/custom-model-service'
import { customProviderService } from '../services/custom-provider-service'
import { buildOpenAICompatibleChatUrl } from '../providers/openai-compatible-provider'

export function registerSettingsIpcHandlers(): void {
  ipcMain.handle('settings:get-api-key', async (_, keyName = 'gemini-api-key') =>
    getApiKey(keyName)
  )

  ipcMain.handle('settings:set-api-key', async (_, key, keyName = 'gemini-api-key') =>
    saveApiKey(key, keyName)
  )

  ipcMain.handle(
    'settings:test-api-key',
    async (
      _,
      providerId: string,
      key: string,
      customBaseUrl?: string,
      customModels?: Array<{ modelId: string }>
    ) => {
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
            model: '__from_db__',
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
          context7: {
            url: 'https://mcp.context7.com/mcp',
            model: 'mcp'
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

        let conf = providerUrls[providerId]
        if (!conf) {
          if (customBaseUrl) {
            conf = {
              url: buildOpenAICompatibleChatUrl(customBaseUrl),
              model: '__from_db__'
            }
          } else {
            const customProvider = customProviderService.getCustomProvider(providerId)
            if (!customProvider) {
              return {
                success: false,
                message: `Provider "${providerId}" does not support API key testing.`
              }
            }
            conf = {
              url: buildOpenAICompatibleChatUrl(customProvider.base_url),
              model: '__from_db__'
            }
          }
        }

        let model = conf.model
        if (model === '__from_db__') {
          const modelsList =
            customModels && customModels.length > 0
              ? customModels.map((m) => ({ model_id: m.modelId }))
              : customModelService.listCustomModels().filter((m) => m.host === providerId)

          if (modelsList.length === 0) {
            const customProvider = customProviderService.getCustomProvider(providerId)
            const builtInNames: Record<string, string> = {
              opencode: 'OpenCode',
              openrouter: 'OpenRouter',
              agentrouter: 'AgentRouter'
            }
            const name = customProvider?.name || builtInNames[providerId] || providerId
            return {
              success: false,
              message: `Please add at least one model for ${name} before testing.`
            }
          }
          model = modelsList[0].model_id
        }

        const extraHeaders: Record<string, string> = conf.headers || {}
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          ...extraHeaders
        }

        let url = conf.url
        const isGemini = providerId === 'gemini'
        const isExa = providerId === 'exa'
        const isContext7 = providerId === 'context7'
        if (isGemini) {
          url = `${conf.url}?key=${encodeURIComponent(key)}`
        } else if (isContext7) {
          headers['CONTEXT7_API_KEY'] = key
          headers['Accept'] = 'application/json, text/event-stream'
        } else {
          headers['Authorization'] = `Bearer ${key}`
          headers['x-api-key'] = key
        }

        // Context7 requires a two-step MCP Streamable HTTP flow:
        // 1. Initialize → server returns `mcp-session-id` in response header
        // 2. tools/call with that session ID
        // For testing, step 1 alone is sufficient to verify the API key is accepted.
        if (isContext7) {
          const initHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            CONTEXT7_API_KEY: key
          }
          const initBody = {
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
              protocolVersion: '2024-11-05',
              capabilities: {},
              clientInfo: { name: 'myagent', version: '1.0.0' }
            }
          }
          const initRes = await fetch(conf.url, {
            method: 'POST',
            headers: initHeaders,
            body: JSON.stringify(initBody)
          })

          // Read session ID from header BEFORE consuming body
          const sessionId = initRes.headers.get('mcp-session-id')
          await initRes.text().catch(() => {}) // consume body to free connection

          if (!initRes.ok) {
            return {
              success: false,
              message: `HTTP ${initRes.status}: Invalid API key or connection failed.`
            }
          }

          if (!sessionId) {
            return {
              success: false,
              message: 'Context7 did not return a session ID. API key may be invalid.'
            }
          }

          return { success: true, message: 'Connection successful! API key is valid.' }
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
    }
  )

  ipcMain.handle('settings:get-setting', async (_, key) => {
    try {
      // Context7 / Exa enable live in mcp_servers after migrations 037 / 039.
      if (key === 'mcp-enabled-context7' || key === 'mcp-enabled-exa') {
        const serverId = key === 'mcp-enabled-context7' ? 'context7' : 'exa'
        try {
          const row = db.prepare('SELECT enabled FROM mcp_servers WHERE id = ?').get(serverId) as
            | { enabled: number }
            | undefined
          if (row) return row.enabled === 1 ? 'true' : 'false'
        } catch {
          /* fall through to app_settings */
        }
      }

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
      // Keep Settings UI key shape stable while writing Context7/Exa to mcp_servers.
      if (key === 'mcp-enabled-context7' || key === 'mcp-enabled-exa') {
        const serverId = key === 'mcp-enabled-context7' ? 'context7' : 'exa'
        const enabled = value === true || value === 'true' || value === 1 || value === '1'
        try {
          const result = db
            .prepare(
              `UPDATE mcp_servers
               SET enabled = ?, updated_at = datetime('now')
               WHERE id = ?`
            )
            .run(enabled ? 1 : 0, serverId)
          if (result.changes > 0) {
            return { success: true }
          }
        } catch (e) {
          console.error(`Failed to update mcp_servers for ${serverId}:`, e)
        }
      }

      db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(key, value)

      if (key === 'theme') {
        if (value === 'light' || value === 'dark' || value === 'system') {
          nativeTheme.themeSource = value
        } else if (value === 'dim') {
          nativeTheme.themeSource = 'dark'
        }
      }

      return { success: true }
    } catch (error) {
      console.error(`Failed to set setting ${key}:`, error)
      throw error
    }
  })
}
