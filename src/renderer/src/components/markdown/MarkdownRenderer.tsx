import React, { createContext, useContext, useId, useMemo, memo, useCallback } from 'react'
import ReactMarkdown from 'react-markdown'
import { highlightReactNode } from '../../lib/highlight'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/atom-one-dark.css'
import { StandardCodeBlock } from './StandardCodeBlock'
import { RichFenceBlock } from './RichFenceBlock'
import { extractRichFenceStates } from '../../lib/rich-preview/rich-fence-state'
import { renderFileIcon } from '../../lib/file-icons'
import { normalizeRichVisualOutput } from '../../../../../packages/shared/src/visual-output-normalizer'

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

interface MarkdownRenderContextValue {
  isStreaming: boolean
  richFenceStates: ReturnType<typeof extractRichFenceStates>
  highlight: (node: React.ReactNode) => React.ReactNode
  resolveHeadingId: (children: React.ReactNode, node?: any) => string | undefined
}

const MarkdownRenderContext = createContext<MarkdownRenderContextValue>({
  isStreaming: false,
  richFenceStates: [],
  highlight: (node) => node,
  resolveHeadingId: () => undefined
})

/**
 * Stable code renderer so completed rich previews keep their component identity
 * while later text chunks continue updating the surrounding Markdown response.
 */
function MarkdownCodeRenderer({ node, inline, className, children }: any): React.JSX.Element {
  const { isStreaming, richFenceStates } = useContext(MarkdownRenderContext)
  const match = /language-(\w+)/.exec(className || '')
  const language = match ? match[1] : ''
  const codeString = inline ? '' : extractTextFromChildren(children).replace(/\n$/, '')
  const normalizedLanguage = language.toLowerCase()
  const isRichVisual = ['mermaid', 'chart', 'chartjs'].includes(normalizedLanguage)

  if (isRichVisual && !inline) {
    const startLine = node?.position?.start?.line
    const fenceState = richFenceStates.find(
      (state) =>
        state.startLine === startLine &&
        (state.language === normalizedLanguage ||
          (state.language === 'chartjs' && normalizedLanguage === 'chart') ||
          (state.language === 'chart' && normalizedLanguage === 'chartjs'))
    )

    return (
      <RichFenceBlock
        key={fenceState?.id}
        fenceId={fenceState?.id}
        language={language}
        source={codeString}
        isStreaming={isStreaming}
        isFenceComplete={!isStreaming || fenceState?.isComplete === true}
        visualState={fenceState?.visualState}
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
}

function MarkdownHeading1({ node, children }: any): React.JSX.Element {
  const { highlight, resolveHeadingId } = useContext(MarkdownRenderContext)
  return (
    <h1
      id={resolveHeadingId(children, node)}
      className="scroll-mt-20 mt-6 mb-3 text-[1.375rem] font-semibold leading-8 text-foreground first:mt-0"
    >
      {highlight(children)}
    </h1>
  )
}

function MarkdownHeading2({ node, children }: any): React.JSX.Element {
  const { highlight, resolveHeadingId } = useContext(MarkdownRenderContext)
  return (
    <h2
      id={resolveHeadingId(children, node)}
      className="scroll-mt-20 mt-5 mb-2.5 text-lg font-semibold leading-7 text-foreground first:mt-0"
    >
      {highlight(children)}
    </h2>
  )
}

function MarkdownHeading3({ node, children }: any): React.JSX.Element {
  const { highlight, resolveHeadingId } = useContext(MarkdownRenderContext)
  return (
    <h3
      id={resolveHeadingId(children, node)}
      className="scroll-mt-20 mt-4 mb-2 text-base font-semibold leading-6 text-foreground first:mt-0"
    >
      {highlight(children)}
    </h3>
  )
}

function MarkdownParagraph({ children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  return (
    <p className="mb-3 leading-[1.65] text-muted-foreground last:mb-0">{highlight(children)}</p>
  )
}

function MarkdownListItem({ children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  return (
    <li className="pl-1 leading-[1.65] text-muted-foreground [&>p]:mb-0">{highlight(children)}</li>
  )
}

function MarkdownLink({ href, children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  if (href && href.startsWith('mention://')) {
    const path = href.replace('mention://', '')
    const isFolder = !path.includes('.') || path.endsWith('/')
    return (
      <span
        title={path}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 mx-0.5 rounded bg-accent/10 border border-accent/20 text-foreground font-mono text-[12px] select-none align-middle font-medium"
      >
        {renderFileIcon({
          path,
          isFolder,
          className: 'w-3.5 h-3.5 shrink-0'
        })}
        <span>{children}</span>
      </span>
    )
  }

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-accent underline decoration-accent/40 underline-offset-2 transition-colors hover:text-accent/80 hover:decoration-accent"
    >
      {highlight(children)}
    </a>
  )
}

function MarkdownTableHeader({ children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  return (
    <th className="min-w-40 border-b border-border/80 px-3.5 py-2.5 text-left align-bottom text-[11px] font-semibold uppercase text-foreground/80 first:min-w-36 [&+&]:border-l [&+&]:border-border/60">
      {highlight(children)}
    </th>
  )
}

function MarkdownTableCell({ children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  return (
    <td className="min-w-40 border-b border-border/50 px-3.5 py-2.5 align-top text-foreground/80 last:border-r-0 first:min-w-36 [&+&]:border-l [&+&]:border-border/40">
      {highlight(children)}
    </td>
  )
}

function MarkdownStrong({ children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  return <strong className="font-semibold text-foreground">{highlight(children)}</strong>
}

function MarkdownEmphasis({ children }: any): React.JSX.Element {
  const { highlight } = useContext(MarkdownRenderContext)
  return <em className="italic text-muted-foreground">{highlight(children)}</em>
}

const MARKDOWN_COMPONENTS = {
  h1: MarkdownHeading1,
  h2: MarkdownHeading2,
  h3: MarkdownHeading3,
  p: MarkdownParagraph,
  code: MarkdownCodeRenderer,
  ul: ({ children }: any) => (
    <ul className="mb-3 list-disc space-y-1.5 pl-5 text-muted-foreground marker:text-accent [&_ul]:mt-1.5 [&_ol]:mt-1.5 [&_ul]:mb-0 [&_ol]:mb-0">
      {children}
    </ul>
  ),
  ol: ({ children }: any) => (
    <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-muted-foreground marker:font-medium marker:text-foreground/70 [&_ul]:mt-1.5 [&_ol]:mt-1.5 [&_ul]:mb-0 [&_ol]:mb-0">
      {children}
    </ol>
  ),
  li: MarkdownListItem,
  blockquote: ({ children }: any) => (
    <blockquote className="my-4 rounded-r-md border-l-2 border-accent bg-muted/35 py-2.5 pr-4 pl-4 text-muted-foreground [&>p]:mb-0">
      {children}
    </blockquote>
  ),
  a: MarkdownLink,
  table: ({ children }: any) => <MarkdownTable>{children}</MarkdownTable>,
  thead: ({ children }: any) => (
    <thead className="sticky top-0 z-10 bg-muted text-foreground shadow-[0_1px_0_var(--border)]">
      {children}
    </thead>
  ),
  tbody: ({ children }: any) => (
    <tbody className="[&>tr:nth-child(even)]:bg-muted/20">{children}</tbody>
  ),
  tr: ({ children }: any) => <tr className="transition-colors hover:bg-muted/35">{children}</tr>,
  th: MarkdownTableHeader,
  td: MarkdownTableCell,
  hr: () => <hr className="my-5 border-border/60" />,
  strong: MarkdownStrong,
  em: MarkdownEmphasis
}

/**
 * Renders parsed Markdown content using ReactMarkdown with support for custom code fence dispatches.
 */
export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  searchKeyword = '',
  isStreaming = false
}: MarkdownRendererProps) {
  const normalizedContent = useMemo(() => {
    const withRichVisualRecovery = normalizeRichVisualOutput(content)
    const withShortFences = normalizeShortPathFences(withRichVisualRecovery)
    return withShortFences.replace(/@\[([^\]]+)\]/g, (_, path) => {
      const basename = path.split(/[/\\]/).pop() || path
      return `[${basename}](mention://${path})`
    })
  }, [content])
  const richFenceStates = useMemo(
    () => extractRichFenceStates(normalizedContent),
    [normalizedContent]
  )
  const reactId = useId().replace(/:/g, '')
  const headings = useMemo(
    () => extractMarkdownHeadings(normalizedContent, `response-${reactId}`),
    [normalizedContent, reactId]
  )
  const headingRenderCounts = useMemo(() => new Map<string, number>(), [headings])
  const resolveHeadingId = useCallback(
    (children: React.ReactNode, node?: any): string | undefined => {
      const line = node?.position?.start?.line
      if (typeof line === 'number') {
        const heading = headings.find((item) => item.line === line)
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
    },
    [headings, reactId, headingRenderCounts]
  )

  const highlight = useCallback(
    (node: React.ReactNode) => {
      if (!searchKeyword || !searchKeyword.trim()) return node
      return highlightReactNode(node, searchKeyword)
    },
    [searchKeyword]
  )
  const renderContextValue = useMemo(
    () => ({ isStreaming, richFenceStates, highlight, resolveHeadingId }),
    [isStreaming, richFenceStates, highlight, resolveHeadingId]
  )

  return (
    <div className="min-w-0 w-full max-w-[46rem] text-[15px] leading-7 text-muted-foreground">
      {headings.length >= 3 && <ResponseOutline headings={headings} />}
      <MarkdownRenderContext.Provider value={renderContextValue}>
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeHighlight]}
          skipHtml={true}
          components={MARKDOWN_COMPONENTS}
        >
          {normalizedContent}
        </ReactMarkdown>
      </MarkdownRenderContext.Provider>
    </div>
  )
})
