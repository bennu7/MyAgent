import { randomUUID } from 'crypto'
import type Database from 'better-sqlite3'

const MIGRATION_NAME = '036_seed_agentrouter_default_models'

/**
 * Seeds AgentRouter default models as editable custom_models rows.
 */
export function runSeedAgentRouterModelsMigration(db: Database.Database): void {
  const executed = db.prepare('SELECT id FROM _migrations WHERE name = ?').get(MIGRATION_NAME)
  if (executed) {
    return
  }

  console.log(`Running programmatic migration: ${MIGRATION_NAME}`)
  try {
    db.transaction(() => {
      const defaultAgentRouterModels: Array<{
        modelId: string
        displayName: string
        contextWindow: number
        maxOutput: number
      }> = [
        { modelId: 'glm-5.1', displayName: 'GLM 5.1', contextWindow: 1000000, maxOutput: 128000 },
        { modelId: 'glm-5.2', displayName: 'GLM 5.2', contextWindow: 1000000, maxOutput: 128000 },
        {
          modelId: 'deepseek-v4-flash',
          displayName: 'DeepSeek V4 Flash',
          contextWindow: 1000000,
          maxOutput: 128000
        },
        {
          modelId: 'deepseek-v4-pro',
          displayName: 'DeepSeek V4 Pro',
          contextWindow: 1000000,
          maxOutput: 384000
        },
        {
          modelId: 'claude-sonnet-4-5',
          displayName: 'Claude Sonnet 4.5',
          contextWindow: 200000,
          maxOutput: 64000
        },
        {
          modelId: 'claude-sonnet-4-6',
          displayName: 'Claude Sonnet 4.6',
          contextWindow: 1000000,
          maxOutput: 64000
        },
        {
          modelId: 'claude-opus-4-6',
          displayName: 'Claude Opus 4.6',
          contextWindow: 1000000,
          maxOutput: 128000
        },
        {
          modelId: 'claude-opus-4-7',
          displayName: 'Claude Opus 4.7',
          contextWindow: 1000000,
          maxOutput: 128000
        },
        {
          modelId: 'claude-opus-4-8',
          displayName: 'Claude Opus 4.8',
          contextWindow: 1000000,
          maxOutput: 128000
        },
        {
          modelId: 'claude-haiku-4-5-20251001',
          displayName: 'Claude Haiku 4.5',
          contextWindow: 200000,
          maxOutput: 64000
        },
        { modelId: 'gpt-5.5', displayName: 'GPT-5.5', contextWindow: 1050000, maxOutput: 128000 },
        { modelId: 'gpt-5.4', displayName: 'GPT-5.4', contextWindow: 1050000, maxOutput: 128000 }
      ]

      const insertModel = db.prepare(`
            INSERT OR IGNORE INTO custom_models
              (id, model_id, display_name, host, capabilities, context_window, max_output)
            VALUES (?, ?, ?, 'agentrouter', '[]', ?, ?)
          `)

      for (const model of defaultAgentRouterModels) {
        insertModel.run(
          randomUUID(),
          model.modelId,
          model.displayName,
          model.contextWindow,
          model.maxOutput
        )
      }

      db.prepare('INSERT INTO _migrations (name) VALUES (?)').run(MIGRATION_NAME)
    })()
    console.log(`✓ Programmatic migration ${MIGRATION_NAME} completed successfully`)
  } catch (err) {
    console.error(`Failed to run programmatic migration ${MIGRATION_NAME}:`, err)
  }
}
