import React from 'react'
import { MarkdownRenderer } from './markdown/MarkdownRenderer'

interface Props {
  content: string
  searchKeyword?: string
  isStreaming?: boolean
}

/**
 * Backward-compatible wrapper for MarkdownRenderer used by the rest of the application.
 */
function MarkdownResponse({
  content,
  searchKeyword = '',
  isStreaming = false
}: Props): React.JSX.Element {
  return (
    <MarkdownRenderer content={content} searchKeyword={searchKeyword} isStreaming={isStreaming} />
  )
}

export default React.memo(MarkdownResponse)
