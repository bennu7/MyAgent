import db from '../db'
import { randomUUID } from 'crypto'

export interface CustomModel {
  id: string
  model_id: string
  display_name: string
  provider: string
  created_at: string
}

export class CustomModelService {
  addCustomModel(modelId: string, displayName: string, provider: string): CustomModel {
    const id = randomUUID()
    const stmt = db.prepare(`
      INSERT INTO custom_models (id, model_id, display_name, provider)
      VALUES (?, ?, ?, ?)
    `)
    stmt.run(id, modelId, displayName, provider)
    return {
      id,
      model_id: modelId,
      display_name: displayName,
      provider,
      created_at: new Date().toISOString()
    }
  }

  removeCustomModel(modelId: string): boolean {
    const stmt = db.prepare('DELETE FROM custom_models WHERE model_id = ?')
    const result = stmt.run(modelId)
    return result.changes > 0
  }

  listCustomModels(): CustomModel[] {
    const stmt = db.prepare(
      'SELECT id, model_id, display_name, provider, created_at FROM custom_models ORDER BY created_at DESC'
    )
    return stmt.all() as CustomModel[]
  }

  getCustomModel(modelId: string): CustomModel | null {
    const stmt = db.prepare(
      'SELECT id, model_id, display_name, provider, created_at FROM custom_models WHERE model_id = ?'
    )
    return (stmt.get(modelId) as CustomModel) || null
  }
}

export const customModelService = new CustomModelService()
