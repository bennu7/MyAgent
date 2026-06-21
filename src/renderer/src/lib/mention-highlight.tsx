import React from 'react'
import { File, Folder } from 'lucide-react'

/**
 * Renders text with mentions replaced by stylized inline badges (with file/folder icons).
 * The resulting nodes have the EXACT same character representation width layout to prevent cursor misalignment.
 */
export function renderMentionHighlightOverlayText(text: string): React.ReactNode {
  const regex = /@\[([^\]]+)\]/g
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match

  while ((match = regex.exec(text)) !== null) {
    const matchIndex = match.index
    const path = match[1]

    if (matchIndex > lastIndex) {
      parts.push(text.substring(lastIndex, matchIndex))
    }

    const isFolder = !path.includes('.') || path.endsWith('/')

    parts.push(
      <span
        key={matchIndex}
        className="bg-accent/15 rounded text-foreground inline-flex items-center font-inherit select-none align-baseline"
      >
        <span className="relative inline-flex items-center pointer-events-none">
          <span className="opacity-0">@[</span>
          <span className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
            {isFolder ? (
              <Folder className="w-3.5 h-3.5 text-accent" />
            ) : (
              <File className="w-3.5 h-3.5 text-muted-foreground" />
            )}
          </span>
        </span>
        <span>{path}</span>
        <span className="opacity-0">]</span>
      </span>
    )

    lastIndex = regex.lastIndex
  }

  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex))
  }

  return parts.length > 0 ? <React.Fragment>{parts}</React.Fragment> : text
}
