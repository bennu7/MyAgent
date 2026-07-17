import type { PlaybookDefinition, PlaybookListResult, PlaybookPromptMatchResult } from '../playbook'

export interface PlaybookIpc {
  playbook: {
    list: (projectId: string) => Promise<PlaybookListResult>
    matchPrompt: (params: {
      projectId: string
      playbookId: string
      terminalSessionId?: string | null
    }) => Promise<PlaybookPromptMatchResult>
  }
}

export type { PlaybookDefinition, PlaybookListResult, PlaybookPromptMatchResult }
