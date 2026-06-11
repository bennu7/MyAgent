import React from 'react'
import { MarkdownRenderer } from './markdown/MarkdownRenderer'

interface Props {
  content: string
  searchKeyword?: string
}

/**
 * Backward-compatible wrapper for MarkdownRenderer used by the rest of the application.
 */
function MarkdownResponse({ content, searchKeyword = '' }: Props): React.JSX.Element {
  return <MarkdownRenderer content={content} searchKeyword={searchKeyword} />
}

export default React.memo(MarkdownResponse)
