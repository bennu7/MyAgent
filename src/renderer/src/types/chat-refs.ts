import type React from 'react'

/**
 * Consolidated DOM and mutable refs shared across chat panel hooks.
 *
 * Grouping refs into a single object avoids passing 4+ individual ref props
 * through the hook call chain. These are NOT stored in Zustand because they
 * are either DOM references or high-frequency mutable flags that would cause
 * excessive re-renders if subscribed reactively.
 */
export interface ChatPanelRefs {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>
  messagesEndRef: React.RefObject<HTMLDivElement | null>
  forceScrollOnNextMessageRef: React.RefObject<boolean>
  scrollRafRef: React.RefObject<number | null>
  isNearBottomRef: React.RefObject<boolean>
}
