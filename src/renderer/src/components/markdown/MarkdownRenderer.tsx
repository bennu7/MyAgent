import React, { useId, useMemo, memo, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import { highlightReactNode } from '../../lib/highlight'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/atom-one-dark.css'
import { StandardCodeBlock } from './StandardCodeBlock'
import { RichFenceBlock } from './RichFenceBlock'
import { extractRichFenceStates } from '../../lib/rich-preview/rich-fence-state'

export interface MarkdownRendererProps {
  content: string
  searchKeyword?: string
  isStreaming?: boolean
}

import {
  slugifyHeading,
  extractMarkdownHeadings,
  extractTextFromChildren,
  normalizeShortPathFences
} from '../../lib/markdown-utils'
import { ResponseOutline } from './ResponseOutline'
import { MarkdownTable } from './MarkdownTable'

/**
 * Renders parsed Markdown content using ReactMarkdown with support for custom code fence dispatches.
 */
export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  searchKeyword = '',
  isStreaming = false
}: MarkdownRendererProps) {
  const normalizedContent = useMemo(() => normalizeShortPathFences(content), [content])
  const richFenceStates = useMemo(
    () => extractRichFenceStates(normalizedContent),
    [normalizedContent]
  )
  const reactId = useId().replace(/:/g, '')
  const headings = useMemo(
    () => extractMarkdownHeadings(normalizedContent, `response-${reactId}`),
    [normalizedContent, reactId]
  )
  const headingRenderCounts = new Map<string, number>()
  let richFenceRenderIndex = 0

  const resolveHeadingId = (children: React.ReactNode, node?: any): string | undefined => {
    const line = node?.position?.start?.line
    if (typeof line === 'number') {
      const heading = headings.find((h) => h.line === line)
      if (heading) return heading.id
    }

    const text = extractTextFromChildren(children)
      .replace(/[`*_~]/g, '')
      .trim()
    const slug = slugifyHeading(text)
    const occurrence = (headingRenderCounts.get(slug) ?? 0) + 1
    headingRenderCounts.set(slug, occurrence)
    return headings.find(
      (heading) =>
        heading.id === `response-${reactId}-${slug}${occurrence > 1 ? `-${occurrence}` : ''}`
    )?.id
  }

  const highlight = useCallback(
    (node: React.ReactNode) => {
      if (!searchKeyword || !searchKeyword.trim()) return node
      return highlightReactNode(node, searchKeyword)
    },
    [searchKeyword]
  )

  return (
    <div className="min-w-0 w-full max-w-[46rem] text-[15px] leading-7 text-muted-foreground">
      {headings.length >= 3 && <ResponseOutline headings={headings} />}
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        skipHtml={true}
        components={{
          // Headings
          h1: ({ node, children }) => (
            <h1
              id={resolveHeadingId(children, node)}
              className="scroll-mt-20 mt-6 mb-3 text-[1.375rem] font-semibold leading-8 text-foreground first:mt-0"
            >
              {highlight(children)}
            </h1>
          ),
          h2: ({ node, children }) => (
            <h2
              id={resolveHeadingId(children, node)}
              className="scroll-mt-20 mt-5 mb-2.5 text-lg font-semibold leading-7 text-foreground first:mt-0"
            >
              {highlight(children)}
            </h2>
          ),
          h3: ({ node, children }) => (
            <h3
              id={resolveHeadingId(children, node)}
              className="scroll-mt-20 mt-4 mb-2 text-base font-semibold leading-6 text-foreground first:mt-0"
            >
              {highlight(children)}
            </h3>
          ),

          // Paragraphs
          p: ({ children }) => (
            <p className="mb-3 leading-[1.65] text-muted-foreground last:mb-0">
              {highlight(children)}
            </p>
          ),

          // Dispatch code blocks
          code: ({ inline, className, children }: any) => {
            const match = /language-(\w+)/.exec(className || '')
            const language = match ? match[1] : ''

            const codeString = inline ? '' : extractTextFromChildren(children).replace(/\n$/, '')

            const isRichVisual =
              language && ['mermaid', 'chart', 'chartjs'].includes(language.toLowerCase())

            if (isRichVisual && !inline) {
              const fenceState = richFenceStates[richFenceRenderIndex]
              richFenceRenderIndex += 1

              return (
                <RichFenceBlock
                  language={language}
                  source={codeString}
                  isStreaming={isStreaming}
                  isFenceComplete={!isStreaming || fenceState?.isComplete === true}
                >
                  <StandardCodeBlock inline={inline} className={className}>
                    {children}
                  </StandardCodeBlock>
                </RichFenceBlock>
              )
            }

            return (
              <StandardCodeBlock inline={inline} className={className}>
                {children}
              </StandardCodeBlock>
            )
          },

          // Lists
          ul: ({ children }) => (
            <ul className="mb-3 list-disc space-y-1.5 pl-5 text-muted-foreground marker:text-accent [&_ul]:mt-1.5 [&_ol]:mt-1.5 [&_ul]:mb-0 [&_ol]:mb-0">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-muted-foreground marker:font-medium marker:text-foreground/70 [&_ul]:mt-1.5 [&_ol]:mt-1.5 [&_ul]:mb-0 [&_ol]:mb-0">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="pl-1 leading-[1.65] text-muted-foreground [&>p]:mb-0">
              {highlight(children)}
            </li>
          ),

          // Blockquotes
          blockquote: ({ children }) => (
            <blockquote className="my-4 rounded-r-md border-l-2 border-accent bg-muted/35 py-2.5 pr-4 pl-4 text-muted-foreground [&>p]:mb-0">
              {highlight(children)}
            </blockquote>
          ),

          // Links
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:text-accent/80 hover:decoration-accent"
            >
              {highlight(children)}
            </a>
          ),

          // Tables
          table: ({ children }) => <MarkdownTable>{children}</MarkdownTable>,
          thead: ({ children }) => (
            <thead className="sticky top-0 z-10 bg-muted text-foreground shadow-[0_1px_0_var(--border)]">
              {children}
            </thead>
          ),
          tbody: ({ children }) => (
            <tbody className="[&>tr:nth-child(even)]:bg-muted/20">{children}</tbody>
          ),
          tr: ({ children }) => <tr className="transition-colors hover:bg-muted/35">{children}</tr>,
          th: ({ children }) => (
            <th className="min-w-40 border-b border-border/80 px-3.5 py-2.5 text-left align-bottom text-[11px] font-semibold uppercase text-foreground/80 first:min-w-36 [&+&]:border-l [&+&]:border-border/60">
              {highlight(children)}
            </th>
          ),
          td: ({ children }) => (
            <td className="min-w-40 border-b border-border/50 px-3.5 py-2.5 align-top text-foreground/80 last:border-r-0 first:min-w-36 [&+&]:border-l [&+&]:border-border/40">
              {highlight(children)}
            </td>
          ),

          // Horizontal rule
          hr: () => <hr className="my-5 border-border/60" />,

          // Strong & emphasis
          strong: ({ children }) => (
            <strong className="font-semibold text-foreground">{highlight(children)}</strong>
          ),
          em: ({ children }) => (
            <em className="italic text-muted-foreground">{highlight(children)}</em>
          )
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  )
})
