/**
 * Interactive session playbook (Phase 13 M3).
 * Describes terminal state assumptions for the agent — never credentials.
 */
export interface PlaybookDefinition {
  id: string
  label: string
  description?: string
  /** Substrings that should appear in the live terminal prompt when this playbook applies. */
  expected_prompt_patterns: string[]
  /** Prefer using the chat-bound terminal when true. */
  bound_terminal_hint?: boolean
  agent_guidance_en: string
  agent_guidance_id: string
  /**
   * Must always be empty. Present only so invalid files can be rejected.
   * Never store passwords, API keys, or secrets in playbooks.
   */
  credential_fields?: string[]
  /** Built-in templates ship with the app; project files are custom. */
  source: 'builtin' | 'project'
}

export interface PlaybookListResult {
  success: boolean
  playbooks: PlaybookDefinition[]
  errors?: Array<{ file?: string; message: string }>
}

export interface PlaybookPromptMatchResult {
  success: boolean
  playbookId: string
  matched: boolean
  currentPrompt?: string
  message?: string
  error?: string
}
