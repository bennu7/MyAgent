import db from '../db'
import { randomUUID } from 'crypto'

export interface CustomModel {
  id: string
  model_id: string
  display_name: string
  host: string
  capabilities: string // JSON string array, e.g. '["vision"]'
  context_window: number
  max_output: number
  created_at: string
}

export class CustomModelService {
  addCustomModel(
    modelId: string,
    displayName: string,
    host: string,
    capabilities: string[] = [],
    contextWindow = 128000,
    maxOutput = 8000
  ): CustomModel {
    const id = randomUUID()
    const capsJson = JSON.stringify(capabilities)
    const stmt = db.prepare(`
      INSERT INTO custom_models (id, model_id, display_name, host, capabilities, context_window, max_output)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    stmt.run(id, modelId, displayName, host, capsJson, contextWindow, maxOutput)
    return {
      id,
      model_id: modelId,
      display_name: displayName,
      host,
      capabilities: capsJson,
      context_window: contextWindow,
      max_output: maxOutput,
      created_at: new Date().toISOString()
    }
  }

  removeCustomModel(modelId: string): boolean {
    const stmt = db.prepare('DELETE FROM custom_models WHERE model_id = ?')
    const result = stmt.run(modelId)
    return result.changes > 0
  }

  removeCustomModelsByProvider(host: string): number {
    const stmt = db.prepare('DELETE FROM custom_models WHERE host = ?')
    const result = stmt.run(host)
    return result.changes
  }

  updateCustomModel(
    modelId: string,
    displayName: string,
    capabilities: string[] = [],
    contextWindow = 128000,
    maxOutput = 8000
  ): boolean {
    const capsJson = JSON.stringify(capabilities)
    const stmt = db.prepare(`
      UPDATE custom_models
      SET display_name = ?, capabilities = ?, context_window = ?, max_output = ?
      WHERE model_id = ?
    `)
    const result = stmt.run(displayName, capsJson, contextWindow, maxOutput, modelId)
    return result.changes > 0
  }

  listCustomModels(): CustomModel[] {
    const stmt = db.prepare(
      'SELECT id, model_id, display_name, host, capabilities, context_window, max_output, created_at FROM custom_models ORDER BY created_at DESC'
    )
    return stmt.all() as CustomModel[]
  }

  getCustomModel(modelId: string): CustomModel | undefined {
    const stmt = db.prepare(
      'SELECT id, model_id, display_name, host, capabilities, context_window, max_output, created_at FROM custom_models WHERE model_id = ?'
    )
    return stmt.get(modelId) as CustomModel | undefined
  }
}

export const customModelService = new CustomModelService()
