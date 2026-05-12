import { ipcMain } from 'electron'
import db from './db'
import { getApiKey, saveApiKey } from './safe-storage'
import { GoogleGenAI } from '@google/genai'
import https from 'https'

function createGeminiClient(): GoogleGenAI {
  const apiKey = getApiKey()
  if (!apiKey) {
    throw new Error('API key not configured')
  }
  return new GoogleGenAI({ apiKey })
}

export interface GeminiModel {
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
}

const CURATED_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-exp',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-thinking-exp',
  'gemini-3.0-flash-preview',
  'gemini-3.1-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.1-pro-preview',
  'gemini-2.0-pro-vision'
]

const EXCLUDE_PATTERNS = [
  'tts',
  'tts-',
  'preview-customtools',
  'nanobanana',
  'veo',
  'image',
  'imagen',
  'embedding',
  'audio',
  'code',
  'mistral',
  'llama',
  'flash-exp',
  'gemini-2.0-flash'
]

function shouldExcludeModel(modelName: string): boolean {
  const lower = modelName.toLowerCase()
  return EXCLUDE_PATTERNS.some((pattern) => lower.includes(pattern))
}

function isVisionModel(name: string): boolean {
  const lower = name.toLowerCase()
  return lower.includes('vision') || lower.includes('pro-vision')
}

function categorizeModel(name: string, supportedMethods: string[]): 'text' | 'vision' | 'unknown' {
  if (isVisionModel(name)) return 'vision'
  if (supportedMethods.includes('generateContent')) return 'text'
  return 'unknown'
}

function fetchModelsViaRest(apiKey: string): Promise<GeminiModel[]> {
  return new Promise((resolve, reject) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`
    https
      .get(url, (res) => {
        let data = ''
        res.on('data', (chunk) => (data += chunk))
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data)
            if (parsed.models) {
              const filteredModels: GeminiModel[] = parsed.models
                .filter((m: { name?: string; supportedGenerationMethods?: string[] }) => {
                  const modelName = m.name?.replace('models/', '') || ''
                  if (shouldExcludeModel(modelName)) return false
                  const isCurated = CURATED_MODELS.some(
                    (curated) => modelName.includes(curated) || curated.includes(modelName)
                  )
                  return isCurated && m.supportedGenerationMethods?.includes('generateContent')
                })
                .map(
                  (m: {
                    name?: string
                    description?: string
                    supportedGenerationMethods?: string[]
                  }) => {
                    const modelName = m.name || ''
                    return {
                      name: modelName,
                      displayName: modelName.replace('models/', ''),
                      description: m.description || '',
                      supportedMethods: m.supportedGenerationMethods || [],
                      type: categorizeModel(modelName, m.supportedGenerationMethods || [])
                    }
                  }
                )
                .filter((m: GeminiModel) => m.type !== 'unknown')
                .sort((a: GeminiModel, b: GeminiModel) => {
                  const aIdx = CURATED_MODELS.findIndex(
                    (c) => a.name.includes(c) || c.includes(a.name)
                  )
                  const bIdx = CURATED_MODELS.findIndex(
                    (c) => b.name.includes(c) || c.includes(b.name)
                  )
                  return aIdx - bIdx
                })
              resolve(filteredModels)
            } else {
              reject(new Error('Invalid response from API'))
            }
          } catch (e) {
            reject(e)
          }
        })
      })
      .on('error', reject)
  })
}

export function registerIpcHandlers(): void {
  ipcMain.handle('db:query', async (_, { sql, params }) => {
    try {
      if (sql.trim().toUpperCase().startsWith('SELECT')) {
        return db.prepare(sql).all(params || [])
      } else {
        return db.prepare(sql).run(params || [])
      }
    } catch (error: unknown) {
      console.error('DB Error:', error)
      throw error
    }
  })

  ipcMain.handle('settings:get-api-key', async () => getApiKey())
  ipcMain.handle('settings:set-api-key', async (_, key) => saveApiKey(key))
  ipcMain.handle('terminal:spawn', async () => 'session-1')
  ipcMain.handle('terminal:list', async () => [])

  ipcMain.handle('models:list', async () => {
    console.log('Fetching available models...')
    try {
      const apiKey = getApiKey()
      if (!apiKey) throw new Error('API key not configured')
      const models = await fetchModelsViaRest(apiKey)
      console.log(`Found ${models.length} models`)
      return { success: true, models }
    } catch (error: unknown) {
      console.error('Models list error:', error)
      throw error
    }
  })

  ipcMain.handle('agent:execute', async (_, { agentId, prompt, model }) => {
    console.log(`Executing agent ${agentId} with prompt: ${prompt}, model: ${model || 'default'}`)
    try {
      const ai = createGeminiClient()
      const selectedModel = model || 'gemini-3.0-flash-preview'
      const result = await ai.models.generateContent({
        model: selectedModel,
        contents: prompt
      })
      return { success: true, response: result.text || 'No response' }
    } catch (error: unknown) {
      console.error('Agent execution error:', error)
      throw error
    }
  })

  ipcMain.handle('agent:stop', async (_, agentId) => {
    console.log(`Stopping agent ${agentId}`)
  })
}
