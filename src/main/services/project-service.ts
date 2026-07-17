import db from '../db'
import { mkdirSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import { playbookService } from './playbook-service'

export class ProjectService {
  list(): any[] {
    return db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all()
  }

  create(id: string, name: string, path: string): any {
    db.prepare(
      'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)'
    ).run(id, name, path)

    this.initWorkspaceFolder(path, name)
    return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
  }

  delete(id: string): void {
    const deleteProject = db.transaction((projectId: string) => {
      db.prepare('DELETE FROM terminal_commands WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM tool_calls WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM conversations WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM chat_sessions WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM terminal_sessions WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM workspace_memory WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM artifacts WHERE project_id = ?').run(projectId)
      db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
    })
    deleteProject(id)
  }

  private initWorkspaceFolder(projectPath: string, projectName: string): void {
    const workspaceDir = join(projectPath, '.workspace')
    if (!existsSync(workspaceDir)) {
      mkdirSync(workspaceDir, { recursive: true })
    }

    const memoryFile = join(workspaceDir, 'memory.md')
    if (!existsSync(memoryFile)) {
      writeFileSync(
        memoryFile,
        `# ${projectName} — Workspace Memory\n\n> File ini digunakan agent untuk menyimpan context project.\n\n## Architecture\n\n(belum ada)\n\n## Conventions\n\n(belum ada)\n\n## Active Tasks\n\n(belum ada)\n`
      )
    }

    const archFile = join(workspaceDir, 'architecture.md')
    if (!existsSync(archFile)) {
      writeFileSync(
        archFile,
        `# ${projectName} — Architecture\n\n> Dokumen ini diisi oleh Planner agent.\n\n## Overview\n\n(belum ada)\n`
      )
    }

    // Phase 13 M3: seed playbooks folder (no credentials — SOP only)
    try {
      playbookService.ensurePlaybooksDir(projectPath)
    } catch {
      /* optional at create time */
    }
  }
}

export const projectService = new ProjectService()
