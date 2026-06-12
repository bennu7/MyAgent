import { useEffect } from 'react'
import { useChatSearchStore } from '../../stores/chat-search-store'

interface UseChatPanelIpcProps {
  handleToggleTerminal: () => void
}

export function useChatPanelIpc({ handleToggleTerminal }: UseChatPanelIpcProps): void {
  // Listen for Ctrl + ` keyboard shortcut to toggle terminal sidebar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === '`') {
        e.preventDefault()
        handleToggleTerminal()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleToggleTerminal])

  // Keydown interceptor for Cmd+F / Ctrl+F and Esc (Dependency-free listener)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const state = useChatSearchStore.getState()

      if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
        e.preventDefault()
        state.setIsSearchActive(true)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
}
