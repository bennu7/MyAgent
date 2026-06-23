import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { getCaretCoordinates } from '../../lib/caret-position'
import { fuzzyMatchIndices, fuzzyScore } from '../../lib/mention-search'

export interface MentionItem {
  name: string
  relativePath: string
  type: 'file' | 'directory'
}

interface UseMentionPickerInput {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  value: string
  onChange: (newValue: string) => void
  projectPath: string | undefined
  /** When false, all effects are skipped — use this to avoid running the hook for non-editing messages. */
  enabled?: boolean
}

export function useMentionPicker({
  textareaRef,
  value,
  onChange,
  projectPath,
  enabled = true
}: UseMentionPickerInput) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [allItems, setAllItems] = useState<MentionItem[]>([])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [isLoading, setIsLoading] = useState(false)
  const [caretCoords, setCaretCoords] = useState({ top: 0, left: 0, height: 16 })
  const [triggerIndex, setTriggerIndex] = useState(-1)

  // Track if files are loaded for the current project
  const lastLoadedPath = useRef<string | null>(null)

  // Load files when projectPath changes or menu is opened
  const loadFiles = useCallback(async () => {
    if (!projectPath) return
    setIsLoading(true)
    try {
      const res = await window.api.workspace.listFiles({
        projectPath,
        maxDepth: 5,
        limit: 3000
      })
      if (res && res.success && res.items) {
        setAllItems(res.items)
        lastLoadedPath.current = projectPath
      } else {
        setAllItems([])
      }
    } catch (err) {
      console.error('Failed to load project files for @ mention:', err)
      setAllItems([])
    } finally {
      setIsLoading(false)
    }
  }, [projectPath])

  // Trigger file loading on focus/open
  useEffect(() => {
    if (!enabled) return
    if (isOpen && projectPath && lastLoadedPath.current !== projectPath) {
      loadFiles()
    }
  }, [enabled, isOpen, projectPath, loadFiles])

  // Monitor cursor position & input changes to detect "@" trigger
  const checkMentionTrigger = useCallback(() => {
    if (!enabled) return
    const el = textareaRef.current
    if (!el || !projectPath) {
      setIsOpen(false)
      return
    }

    const pos = el.selectionStart
    const textBeforeCaret = el.value.substring(0, pos)

    // Find the last "@" index
    const lastAtIdx = textBeforeCaret.lastIndexOf('@')
    if (lastAtIdx === -1) {
      setIsOpen(false)
      return
    }

    // Ensure "@" is at the start of a word/line
    const charBeforeAt = lastAtIdx > 0 ? textBeforeCaret[lastAtIdx - 1] : ''
    const isValidBoundary = lastAtIdx === 0 || /\s/.test(charBeforeAt)

    // Check if there is whitespace between "@" and caret
    const textAfterAt = textBeforeCaret.substring(lastAtIdx + 1)
    const hasSpaceAfterAt = /\s/.test(textAfterAt)

    if (isValidBoundary && !hasSpaceAfterAt) {
      setIsOpen(true)
      setQuery(textAfterAt)
      setTriggerIndex(lastAtIdx)

      // Calculate caret position
      try {
        const coords = getCaretCoordinates(el, lastAtIdx)
        setCaretCoords(coords)
      } catch (err) {
        console.error('Failed to get caret coordinates:', err)
      }
    } else {
      setIsOpen(false)
    }
  }, [enabled, textareaRef, projectPath])

  // Run trigger check on value or selection change
  useEffect(() => {
    checkMentionTrigger()
  }, [value, checkMentionTrigger])

  // Filter items based on query — computed inline, no useEffect needed.
  // Uses fuzzy matching so partial typing like "homecom" still surfaces
  // "home.component.html" via subsequence matching across separators.
  const filteredItems = useMemo(() => {
    if (!enabled || !isOpen) return []

    if (!query) {
      return allItems.slice(0, 50)
    }

    // Score against the file name first (stronger signal) then the full path.
    return allItems
      .map((item) => {
        const nameIndices = fuzzyMatchIndices(query, item.name)
        const pathIndices =
          item.relativePath !== item.name ? fuzzyMatchIndices(query, item.relativePath) : []

        if (nameIndices.length === 0 && pathIndices.length === 0) {
          return { item, score: 0 }
        }

        let score = 0
        if (nameIndices.length > 0) {
          // Name matches get a strong boost so they always outrank path-only matches.
          score = fuzzyScore(query, item.name, nameIndices) + 120
          if (pathIndices.length > 0) {
            // Path match in addition to name match — extra credit.
            score += Math.floor(fuzzyScore(query, item.relativePath, pathIndices) / 4)
          }
        } else {
          score = fuzzyScore(query, item.relativePath, pathIndices) - 20
        }

        return { item, score }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.item.relativePath.localeCompare(b.item.relativePath))
      .map((x) => x.item)
      .slice(0, 50)
  }, [enabled, isOpen, query, allItems])

  // Reset selectedIndex when filteredItems change
  useEffect(() => {
    setSelectedIndex(0)
  }, [filteredItems])

  // Selection insertion helper
  const selectItem = useCallback(
    (item: MentionItem) => {
      const el = textareaRef.current
      if (!el || triggerIndex === -1) return

      const before = el.value.substring(0, triggerIndex)
      const after = el.value.substring(el.selectionStart)
      const insertion = `@[${item.relativePath}] `
      const newValue = before + insertion + after

      onChange(newValue)
      setIsOpen(false)

      // Reset caret position after react render
      setTimeout(() => {
        el.focus()
        const newCursorPos = triggerIndex + insertion.length
        el.setSelectionRange(newCursorPos, newCursorPos)
      }, 0)
    },
    [textareaRef, triggerIndex, onChange]
  )

  const dismiss = useCallback(() => {
    setIsOpen(false)
  }, [])

  // Keyboard navigation handler. Returns true if keypress was intercepted/handled.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
      if (!isOpen) return false

      if (e.key === 'Escape') {
        e.preventDefault()
        dismiss()
        return true
      }

      if (filteredItems.length === 0) return false

      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev + 1) % filteredItems.length)
        return true
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length)
        return true
      }

      if (e.key === 'Enter') {
        e.preventDefault()
        selectItem(filteredItems[selectedIndex])
        return true
      }

      return false
    },
    [isOpen, filteredItems, selectedIndex, selectItem, dismiss]
  )

  return {
    isOpen,
    query,
    items: filteredItems,
    selectedIndex,
    isLoading,
    caretCoords,
    selectItem,
    dismiss,
    handleKeyDown,
    triggerIndex
  }
}
