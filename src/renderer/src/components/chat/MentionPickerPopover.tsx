import React, { useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { File, Folder, Loader2 } from 'lucide-react'
import { MentionItem } from '@renderer/hooks/chat/useMentionPicker'

interface MentionPickerPopoverProps {
  isOpen: boolean
  items: MentionItem[]
  selectedIndex: number
  isLoading: boolean
  caretCoords: { top: number; left: number; height: number }
  onSelectItem: (item: MentionItem) => void
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
}

export function MentionPickerPopover({
  isOpen,
  items,
  selectedIndex,
  isLoading,
  caretCoords,
  onSelectItem,
  textareaRef
}: MentionPickerPopoverProps): React.JSX.Element | null {
  const containerRef = useRef<HTMLDivElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen || selectedIndex === -1 || !scrollContainerRef.current) return

    const scrollContainer = scrollContainerRef.current
    const selectedElement = scrollContainer.querySelector(
      `[data-index="${selectedIndex}"]`
    ) as HTMLElement
    if (selectedElement) {
      const containerRect = scrollContainer.getBoundingClientRect()
      const elemRect = selectedElement.getBoundingClientRect()

      if (elemRect.top < containerRect.top) {
        // Scroll up
        scrollContainer.scrollTop -= containerRect.top - elemRect.top
      } else if (elemRect.bottom > containerRect.bottom) {
        // Scroll down
        scrollContainer.scrollTop += elemRect.bottom - containerRect.bottom
      }
    }
  }, [selectedIndex, isOpen])

  if (!isOpen) return null

  const textarea = textareaRef.current
  if (!textarea) return null

  // Find the closest scroll parent to respect scroll containers, falling back to viewport top
  const scrollParent = textarea.parentElement?.closest(
    '.overflow-y-auto, .overflow-y-scroll'
  ) as HTMLElement | null
  const boundaryTop = scrollParent ? scrollParent.getBoundingClientRect().top : 0
  const textareaRect = textarea.getBoundingClientRect()
  const caretScreenTop = textareaRect.top + caretCoords.top
  const spaceAbove = caretScreenTop - boundaryTop

  // Max popover height is 220px. We need about 230px of space above to fit comfortably.
  const showBelow = spaceAbove < 230

  const popoverStyle: React.CSSProperties = {
    position: 'fixed',
    left: `${textareaRect.left + Math.max(8, Math.min(caretCoords.left, textarea.clientWidth - 380))}px`,
    width: '380px',
    maxHeight: '220px'
  }

  if (showBelow) {
    // Position it below the cursor
    popoverStyle.top = `${textareaRect.top + caretCoords.top + caretCoords.height + 6}px`
  } else {
    // Position it above the cursor
    popoverStyle.bottom = `${window.innerHeight - (textareaRect.top + caretCoords.top) + 6}px`
  }

  return createPortal(
    <div
      ref={containerRef}
      style={popoverStyle}
      className={`z-50 bg-popover border border-border rounded-lg shadow-lg flex flex-col animate-in fade-in ${
        showBelow ? 'slide-in-from-top-2' : 'slide-in-from-bottom-2'
      } duration-200`}
    >
      <div className="flex items-center justify-between text-[10px] text-muted-foreground px-4 py-2 uppercase tracking-wider font-semibold border-b border-border/40 select-none shrink-0">
        <span>Files & Folders</span>
        {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      </div>

      <div
        ref={scrollContainerRef}
        style={{ scrollPadding: '6px' }}
        className="overflow-y-auto flex-1 flex flex-col gap-0.5 p-1.5"
      >
        {items.length === 0 ? (
          <div className="text-xs text-muted-foreground px-2.5 py-3 text-center select-none">
            {isLoading ? 'Loading workspace files...' : 'No matching files found'}
          </div>
        ) : (
          items.map((item, idx) => {
            const isSelected = idx === selectedIndex
            const lastSlashIndex = item.relativePath.lastIndexOf('/')
            const parentDir =
              lastSlashIndex !== -1 ? item.relativePath.substring(0, lastSlashIndex) : ''

            return (
              <button
                key={item.relativePath}
                type="button"
                data-index={idx}
                onClick={() => onSelectItem(item)}
                className={`w-full flex items-center gap-2 px-2.5 py-1 text-left rounded transition-all text-xs cursor-pointer select-none ${
                  isSelected
                    ? 'bg-accent text-accent-foreground font-medium shadow-sm'
                    : 'hover:bg-muted text-foreground'
                }`}
              >
                <span className="shrink-0 opacity-80 flex items-center">
                  {item.type === 'directory' ? (
                    <Folder
                      className={`w-3.5 h-3.5 ${
                        isSelected ? 'text-accent-foreground' : 'text-accent'
                      }`}
                    />
                  ) : (
                    <File
                      className={`w-3.5 h-3.5 ${
                        isSelected ? 'text-accent-foreground' : 'text-muted-foreground'
                      }`}
                    />
                  )}
                </span>
                <div className="flex-1 min-w-0 flex items-baseline justify-between gap-3">
                  <span className="font-semibold font-mono truncate text-[11px]">{item.name}</span>
                  {parentDir && (
                    <span
                      className={`text-[9px] font-mono truncate shrink-0 opacity-60 ${
                        isSelected ? 'text-accent-foreground' : 'text-muted-foreground'
                      }`}
                    >
                      {parentDir}
                    </span>
                  )}
                </div>
              </button>
            )
          })
        )}
      </div>
    </div>,
    document.body
  )
}
export default MentionPickerPopover
