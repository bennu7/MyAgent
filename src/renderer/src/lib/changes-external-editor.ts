const STORAGE_KEY = 'myagent:changes-external-editor'

export interface ChangesExternalEditorOption {
  id: string
  label: string
}

export function readStoredChangesEditorId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function writeStoredChangesEditorId(editorId: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, editorId)
  } catch {
    // Ignore quota / private mode errors.
  }
}

/**
 * Restores the user's last editor choice when still installed; otherwise falls
 * back to the server-provided default without surfacing an error.
 */
export function resolveChangesEditorId({
  editors,
  defaultEditorId,
  storedEditorId
}: {
  editors: ChangesExternalEditorOption[]
  defaultEditorId: string | null
  storedEditorId: string | null
}): string | null {
  if (editors.length === 0) return null

  if (storedEditorId && editors.some((editor) => editor.id === storedEditorId)) {
    return storedEditorId
  }

  if (defaultEditorId && editors.some((editor) => editor.id === defaultEditorId)) {
    return defaultEditorId
  }

  return editors[0]?.id ?? null
}
