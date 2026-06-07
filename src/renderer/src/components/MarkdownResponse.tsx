import React from 'react'
import { MarkdownRenderer } from './markdown/MarkdownRenderer'

interface Props {
  content: string
}

/**
 * Backward-compatible wrapper for MarkdownRenderer used by the rest of the application.
 */
function MarkdownResponse({ content }: Props): React.JSX.Element {
  return <MarkdownRenderer content={content} />
}

export default React.memo(MarkdownResponse)
