import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import db from '../db'
import type { PlaybookDefinition } from '../../../packages/shared/src/types/playbook'
import { getBuiltinPlaybooks } from './playbook-builtins'
import { buildPlaybookGuidanceBlock, parseJsonPlaybook, parseYamlPlaybook } from './playbook-parse'
import { terminalManager } from '../terminal/terminal-manager'

export interface PlaybookLoadError {
  file?: string
  message: string
}

export interface ListPlaybooksResult {
  playbooks: PlaybookDefinition[]
  errors: PlaybookLoadError[]
}

/**
 * Loads built-in + project playbooks. Rejects any file that appears to store secrets.
 */
export class PlaybookService {
  getPlaybooksDir(projectPath: string): string {
    return join(projectPath, '.workspace', 'playbooks')
  }

  ensurePlaybooksDir(projectPath: string): void {
    const dir = this.getPlaybooksDir(projectPath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }

    const readme = join(dir, 'README.md')
    if (!existsSync(readme)) {
      writeFileSync(
        readme,
        [
          '# Terminal session playbooks',
          '',
          'Playbooks tell the agent what interactive terminal state to assume',
          '(e.g. already inside `mysql>`). They must NEVER contain passwords,',
          'API keys, or other secrets.',
          '',
          'Add custom playbooks as `.yaml` or `.json` files in this folder.',
          'See `example-mysql-custom.yaml` for the schema.',
          ''
        ].join('\n'),
        'utf-8'
      )
    }

    const example = join(dir, 'example-mysql-custom.yaml')
    if (!existsSync(example)) {
      writeFileSync(
        example,
        [
          '# Example custom playbook — copy and rename. NO credentials.',
          'id: example-mysql-custom',
          'label: Example MySQL (custom)',
          'description: User already logged into MySQL CLI manually.',
          'expected_prompt_patterns:',
          "  - 'mysql>'",
          '  - MariaDB',
          'bound_terminal_hint: true',
          'agent_guidance_en: |',
          '  The terminal is already in MySQL CLI. Send SQL via terminal_exec.',
          '  Do not ask for passwords. Do not exit unless asked.',
          'agent_guidance_id: |',
          '  Terminal sudah di MySQL CLI. Kirim SQL via terminal_exec.',
          '  Jangan minta password. Jangan exit kecuali diminta.',
          'credential_fields: []',
          ''
        ].join('\n'),
        'utf-8'
      )
    }
  }

  listForProject(projectPath: string | null | undefined): ListPlaybooksResult {
    const errors: PlaybookLoadError[] = []
    const byId = new Map<string, PlaybookDefinition>()

    for (const p of getBuiltinPlaybooks()) {
      byId.set(p.id, p)
    }

    if (projectPath && existsSync(projectPath)) {
      try {
        this.ensurePlaybooksDir(projectPath)
        const dir = this.getPlaybooksDir(projectPath)
        const files = readdirSync(dir).filter(
          (f) =>
            (f.endsWith('.yaml') || f.endsWith('.yml') || f.endsWith('.json')) && !f.startsWith('.')
        )

        for (const file of files) {
          const full = join(dir, file)
          try {
            const raw = readFileSync(full, 'utf-8')
            const parsed = file.endsWith('.json')
              ? parseJsonPlaybook(raw, file)
              : parseYamlPlaybook(raw, file)
            byId.set(parsed.id, { ...parsed, source: 'project' })
          } catch (err) {
            errors.push({
              file,
              message: err instanceof Error ? err.message : String(err)
            })
          }
        }
      } catch (err) {
        errors.push({
          message: err instanceof Error ? err.message : String(err)
        })
      }
    }

    return {
      playbooks: [...byId.values()].sort((a, b) => a.label.localeCompare(b.label)),
      errors
    }
  }

  listForProjectId(projectId: string): ListPlaybooksResult {
    const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId) as
      { path: string } | undefined
    return this.listForProject(project?.path)
  }

  getById(projectPath: string | null | undefined, playbookId: string): PlaybookDefinition | null {
    const { playbooks } = this.listForProject(projectPath)
    return playbooks.find((p) => p.id === playbookId) ?? null
  }

  matchPrompt({
    projectId,
    playbookId,
    terminalSessionId
  }: {
    projectId: string
    playbookId: string
    terminalSessionId?: string | null
  }): {
    matched: boolean
    currentPrompt: string
    message: string
  } {
    const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId) as
      { path: string } | undefined
    const playbook = this.getById(project?.path, playbookId)
    if (!playbook) {
      return {
        matched: false,
        currentPrompt: '',
        message: `Playbook "${playbookId}" not found`
      }
    }

    let currentPrompt = ''
    if (terminalSessionId) {
      try {
        const chunks = terminalManager.readOutput(terminalSessionId, 30)
        const text = chunks.join('')
        // Strip ANSI / OSC so the mismatch banner stays readable in the UI
        const clean = text
          .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
          .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
          .replace(/\r/g, '')
        const lines = clean
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
        currentPrompt = lines[lines.length - 1] || ''
        if (currentPrompt.length > 80) {
          currentPrompt = `${currentPrompt.slice(0, 77)}…`
        }
      } catch {
        currentPrompt = ''
      }
    }

    if (!currentPrompt) {
      return {
        matched: false,
        currentPrompt: '',
        message:
          'Could not read the live terminal prompt. Open the bound terminal and ensure it is active.'
      }
    }

    const patterns = playbook.expected_prompt_patterns || []
    const matched = patterns.length === 0 || patterns.some((p) => currentPrompt.includes(p))

    if (matched) {
      return {
        matched: true,
        currentPrompt,
        message: `Prompt looks compatible with "${playbook.label}"`
      }
    }

    return {
      matched: false,
      currentPrompt,
      message: `Prompt does not match "${playbook.label}". Expected one of: ${patterns.join(', ')}. Login first if needed. (saw: ${currentPrompt})`
    }
  }

  buildGuidanceBlock(playbook: PlaybookDefinition, useEnglish: boolean): string {
    return buildPlaybookGuidanceBlock(playbook, useEnglish)
  }

  parseJsonPlaybook(raw: string, file: string): Omit<PlaybookDefinition, 'source'> {
    return parseJsonPlaybook(raw, file)
  }

  parseYamlPlaybook(raw: string, file: string): Omit<PlaybookDefinition, 'source'> {
    return parseYamlPlaybook(raw, file)
  }
}

export const playbookService = new PlaybookService()
