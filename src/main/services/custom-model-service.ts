import db from '../db'
import { randomUUID } from 'crypto'

export interface CustomModel {
  id: string
  model_id: string
  display_name: string
  provider: string
  capabilities: string // JSON string array, e.g. '["vision"]'
  created_at: string
}

export class CustomModelService {
  addCustomModel(
    modelId: string,
    displayName: string,
    provider: string,
    capabilities: string[] = []
  ): CustomModel {
    const id = randomUUID()
    const capsJson = JSON.stringify(capabilities)
    const stmt = db.prepare(`
      INSERT INTO custom_models (id, model_id, display_name, provider, capabilities)
      VALUES (?, ?, ?, ?, ?)
    `)
    stmt.run(id, modelId, displayName, provider, capsJson)
    return {
      id,
      model_id: modelId,
      display_name: displayName,
      provider,
      capabilities: capsJson,
      created_at: new Date().toISOString()
    }
  }

  removeCustomModel(modelId: string): boolean {
    const stmt = db.prepare('DELETE FROM custom_models WHERE model_id = ?')
    const result = stmt.run(modelId)
    return result.changes > 0
  }

  updateCustomModel(modelId: string, displayName: string, capabilities: string[] = []): boolean {
    const capsJson = JSON.stringify(capabilities)
    const stmt = db.prepare(`
      UPDATE custom_models
      SET display_name = ?, capabilities = ?
      WHERE model_id = ?
    `)
    const result = stmt.run(displayName, capsJson, modelId)
    return result.changes > 0
  }

  listCustomModels(): CustomModel[] {
    const stmt = db.prepare(
      'SELECT id, model_id, display_name, provider, capabilities, created_at FROM custom_models ORDER BY created_at DESC'
    )
    return stmt.all() as CustomModel[]
  }

  getCustomModel(modelId: string): CustomModel | null {
    const stmt = db.prepare(
      'SELECT id, model_id, display_name, provider, capabilities, created_at FROM custom_models WHERE model_id = ?'
    )
    return (stmt.get(modelId) as CustomModel) || null
  }
}

export const customModelService = new CustomModelService()
