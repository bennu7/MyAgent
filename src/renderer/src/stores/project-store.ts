import { create } from 'zustand'

export interface Project {
  id: string
  name: string
  path: string
}

interface ProjectState {
  projects: Project[]
  activeProject: Project | null
  isLoaded: boolean
  loadProjects: () => Promise<void>
  setActiveProject: (project: Project | null) => void
  addProject: (project: Project) => Promise<void>
}

export const useProjectStore = create<ProjectState>((set) => ({
  projects: [],
  activeProject: null,
  isLoaded: false,
  loadProjects: async () => {
    const projects = await window.api.db.query<Project>(
      'SELECT * FROM projects ORDER BY created_at DESC'
    )
    set({ projects, isLoaded: true })
  },
  setActiveProject: (project) => set({ activeProject: project }),
  addProject: async (project) => {
    await window.api.db.query('INSERT INTO projects (id, name, path) VALUES (?, ?, ?)', [
      project.id,
      project.name,
      project.path
    ])
    const projects = await window.api.db.query<Project>(
      'SELECT * FROM projects ORDER BY created_at DESC'
    )
    set({ projects })
  }
}))
