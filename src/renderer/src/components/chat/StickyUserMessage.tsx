import React from 'react'

interface StickyUserMessageProps {
  /** User message text to display, or null to hide the header */
  userMessage: string | null
  /** Callback when user clicks the sticky header to scroll to original message */
  onClick: () => void
}

/**
 * Compact sticky header that shows the user's original question when it scrolls
 * out of view while reading a long assistant response.
 *
 * Positioned as an absolute overlay inside the chat panel's relative ancestor,
 * matching the pattern used by ScrollToBottomButton and ChatSearchBox.
 */
export default function StickyUserMessage({
  userMessage,
  onClick
}: StickyUserMessageProps): React.JSX.Element | null {
  if (!userMessage) return null

  return (
    <div className="absolute top-0 left-0 right-0 z-20 px-3 sm:px-5 lg:px-6">
      <button
        type="button"
        onClick={onClick}
        aria-label="Scroll to original question"
        className="flex items-center gap-2 w-full max-w-[72rem] mx-auto px-4 py-2
                   rounded-t-none rounded-b-sm bg-panel/95 backdrop-blur-xl border border-border/60 shadow-md
                   cursor-pointer hover:bg-panel transition-colors"
      >
        <span className="text-[11px] font-medium text-muted-foreground shrink-0">
          Your question:
        </span>
        <span className="text-xs text-foreground truncate">{userMessage}</span>
      </button>
    </div>
  )
}
