import { useEffect } from 'react'
import { useProjectStore, Project } from '../stores/project-store'
import { useAgentStore, Agent } from '../stores/agent-store'
import { useSettingsStore } from '../stores/settings-store'
import type { Theme } from '../lib/theme/theme-types'

export function useProjects(): {
  projects: Project[]
  activeProject: Project | null
  setActiveProject: (project: Project | null) => void
  deleteProject: (id: string) => Promise<void>
} {
  const { projects, activeProject, loadProjects, setActiveProject, deleteProject, isLoaded } =
    useProjectStore()

  useEffect(() => {
    if (!isLoaded) {
      loadProjects()
    }
  }, [isLoaded, loadProjects])

  return { projects, activeProject, setActiveProject, deleteProject }
}

export function useAgents(): {
  agents: Agent[]
  activeAgent: Agent | null
  setActiveAgent: (agent: Agent | null) => void
} {
  const { agents, activeAgent, loadAgents, setActiveAgent, isLoaded } = useAgentStore()

  useEffect(() => {
    if (!isLoaded) {
      loadAgents()
    }
  }, [isLoaded, loadAgents])

  return { agents, activeAgent, setActiveAgent }
}

export function useSettings(): {
  theme: Theme
  setTheme: (theme: Theme) => Promise<void>
  selectedProvider: string
  setSelectedProvider: (provider: string) => void
  selectedModel: string
  setSelectedModel: (model: string) => void
  availableModels: Array<{
    name: string
    displayName: string
    description: string
    supportedMethods: string[]
    type: 'text' | 'vision' | 'unknown'
    contextWindow?: number
  }>
  modelsError: string | null
  setAvailableModels: (
    models: Array<{
      name: string
      displayName: string
      description: string
      supportedMethods: string[]
      type: 'text' | 'vision' | 'unknown'
      contextWindow?: number
    }>
  ) => void
  setModelsError: (error: string | null) => void
  loadModels: () => Promise<void>
  providers: Record<
    string,
    {
      id: string
      name: string
      apiKey: string | null
      kind: 'llm' | 'search' | 'mcp'
      enabled?: boolean
      description?: string
    }
  >
  setProviderApiKey: (provider: string, key: string) => Promise<void>
  getProviderApiKey: (provider: string) => string | null
  congestedModels: Record<string, { timestamp: number; message: string }>
  markModelAsCongested: (modelId: string, message: string) => void
  clearModelCongestion: (modelId: string) => void
} {
  const {
    theme,
    loadSettings,
    setTheme,
    selectedProvider,
    setSelectedProvider,
    selectedModel,
    availableModels,
    modelsError,
    setSelectedModel,
    setAvailableModels,
    setModelsError,
    loadModels,
    isLoaded,
    providers,
    setProviderApiKey,
    getProviderApiKey,
    congestedModels,
    markModelAsCongested,
    clearModelCongestion
  } = useSettingsStore()

  useEffect(() => {
    if (!isLoaded) {
      loadSettings()
    }
  }, [isLoaded, loadSettings])

  return {
    theme,
    setTheme,
    selectedProvider,
    setSelectedProvider,
    selectedModel,
    setSelectedModel,
    availableModels,
    modelsError,
    setAvailableModels,
    setModelsError,
    loadModels,
    providers,
    setProviderApiKey,
    getProviderApiKey,
    congestedModels,
    markModelAsCongested,
    clearModelCongestion
  }
}
