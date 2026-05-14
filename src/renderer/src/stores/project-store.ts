import { create } from 'zustand'

export interface Project {
  id: string
  name: string
  path: string
  created_at?: string
  updated_at?: string
}

interface ProjectState {
  projects: Project[]
  activeProject: Project | null
  isLoaded: boolean
  loadProjects: () => Promise<void>
  setActiveProject: (project: Project | null) => void
  createProject: (name: string, path: string) => Promise<Project>
  deleteProject: (id: string) => Promise<void>
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  activeProject: null,
  isLoaded: false,

  loadProjects: async () => {
    const projects = await window.api.project.list()
    const current = get().activeProject
    // Jika activeProject sudah tidak ada di list (misal dihapus), reset
    const stillExists = current ? projects.some((p) => p.id === current.id) : false
    set({
      projects,
      isLoaded: true,
      activeProject: stillExists ? current : (projects[0] ?? null)
    })
  },

  setActiveProject: (project) => set({ activeProject: project }),

  createProject: async (name: string, projectPath: string) => {
    const id = crypto.randomUUID()
    const created = await window.api.project.create({ id, name, path: projectPath })
    const projects = await window.api.project.list()
    set({ projects, activeProject: created })
    return created
  },

  deleteProject: async (id: string) => {
    await window.api.project.delete(id)
    const projects = await window.api.project.list()
    const current = get().activeProject
    set({
      projects,
      activeProject: current?.id === id ? (projects[0] ?? null) : current
    })
  }
}))
