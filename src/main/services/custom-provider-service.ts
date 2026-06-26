import db from '../db'

export interface CustomProvider {
  id: string
  name: string
  base_url: string
  created_at: string
}

const RESERVED_IDS = new Set([
  'gemini',
  'openai',
  'openrouter',
  'agentrouter',
  'opencode',
  'exa',
  'context7',
  'custom'
])

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export class CustomProviderService {
  addCustomProvider(id: string, name: string, baseUrl: string): CustomProvider {
    const trimmedId = id.trim().toLowerCase()
    const trimmedName = name.trim()
    const normalizedUrl = normalizeBaseUrl(baseUrl)

    if (!trimmedId || !trimmedName || !normalizedUrl) {
      throw new Error('Provider ID, name, and base URL are required')
    }

    let finalId = trimmedId
    if (RESERVED_IDS.has(finalId)) {
      finalId = `${trimmedId}-custom`
    }

    const baseId = finalId
    let counter = 2
    while (this.getCustomProvider(finalId)) {
      finalId = `${baseId}-${counter}`
      counter++
    }

    if (!/^https?:\/\//i.test(normalizedUrl)) {
      throw new Error('Base URL must start with http:// or https://')
    }

    const stmt = db.prepare(`
      INSERT INTO custom_providers (id, name, base_url)
      VALUES (?, ?, ?)
    `)
    stmt.run(finalId, trimmedName, normalizedUrl)
    return {
      id: finalId,
      name: trimmedName,
      base_url: normalizedUrl,
      created_at: new Date().toISOString()
    }
  }

  removeCustomProvider(id: string): boolean {
    const stmt = db.prepare('DELETE FROM custom_providers WHERE id = ?')
    const result = stmt.run(id)
    return result.changes > 0
  }

  updateCustomProvider(id: string, name: string, baseUrl: string): boolean {
    const trimmedName = name.trim()
    const normalizedUrl = normalizeBaseUrl(baseUrl)

    if (!trimmedName || !normalizedUrl) {
      throw new Error('Provider name and base URL are required')
    }
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      throw new Error('Base URL must start with http:// or https://')
    }

    const stmt = db.prepare(`
      UPDATE custom_providers
      SET name = ?, base_url = ?
      WHERE id = ?
    `)
    const result = stmt.run(trimmedName, normalizedUrl, id)
    return result.changes > 0
  }

  listCustomProviders(): CustomProvider[] {
    const stmt = db.prepare(
      'SELECT id, name, base_url, created_at FROM custom_providers ORDER BY created_at DESC'
    )
    return stmt.all() as CustomProvider[]
  }

  getCustomProvider(id: string): CustomProvider | null {
    const stmt = db.prepare(
      'SELECT id, name, base_url, created_at FROM custom_providers WHERE id = ?'
    )
    return (stmt.get(id) as CustomProvider) || null
  }
}

export const customProviderService = new CustomProviderService()
