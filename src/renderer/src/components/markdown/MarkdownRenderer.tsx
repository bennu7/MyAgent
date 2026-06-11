import React, { useId, useMemo, memo, useRef, useState, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import { Check, ChevronDown, Copy, ListTree, Maximize2, Minimize2 } from 'lucide-react'
import { highlightReactNode } from '../../lib/highlight'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/atom-one-dark.css'
import { StandardCodeBlock } from './StandardCodeBlock'
import { RichFenceBlock } from './RichFenceBlock'
import { HorizontalOverflow } from '../ui/horizontal-overflow'
import { Tooltip, TooltipTrigger, TooltipContent } from '../ui/tooltip'

export interface MarkdownRendererProps {
  content: string
  searchKeyword?: string
}

import { MarkdownHeading, slugifyHeading, extractMarkdownHeadings } from '../../lib/markdown-utils'
// Extract plain text from React children (needed for visualizer detection)
function extractTextFromChildren(children: any): string {
  if (typeof children === 'string') {
    return children
  }

  if (Array.isArray(children)) {
    return children.map(extractTextFromChildren).join('')
  }

  if (React.isValidElement(children)) {
    const props = children.props as any
    if (props && props.children) {
      return extractTextFromChildren(props.children)
    }
  }

  return ''
}

function isLikelyShortReference(value: string): boolean {
  const text = value.trim()
  if (!text || text.length > 180 || /\s/.test(text)) return false

  return (
    /^https?:\/\/\S+$/.test(text) ||
    /^(src|packages|app|lib|components|pages|main|renderer|preload|public|resources)\//.test(
      text
    ) ||
    /^[\w./-]+\.(tsx?|jsx?|json|md|css|scss|html|sql|go|rs|py|yml|yaml)$/.test(text)
  )
}

function normalizeShortPathFences(content: string): string {
  return content
    .replace(
      /([^\n]*?)\s*\(\s*\n```[^\n]*\n([^\n`]+)\n```\s*\n\)/g,
      (match, label: string, path: string) => {
        const normalizedPath = path.trim()
        if (!isLikelyShortReference(normalizedPath)) return match
        return `${label.trim()} (\`${normalizedPath}\`)`
      }
    )
    .replace(/^\s*\.\s*$/gm, '')
}

function ResponseOutline({ headings }: { headings: MarkdownHeading[] }): React.JSX.Element {
  const [open, setOpen] = useState(false)

  const scrollToHeading = (headingId: string) => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    document
      .getElementById(headingId)
      ?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
  }

  return (
    <div className="mb-4 max-w-[76ch] rounded-md border border-border/60 bg-muted/20">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40"
      >
        <ListTree className="size-3.5 text-muted-foreground" />
        On this response
        <span className="text-[10px] font-normal text-muted-foreground">
          {headings.length} sections
        </span>
        <ChevronDown
          className={`ml-auto size-3.5 text-muted-foreground transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open && (
        <nav className="border-t border-border/50 px-2 py-2" aria-label="Response outline">
          {headings.map((heading) => (
            <button
              key={heading.id}
              type="button"
              onClick={() => scrollToHeading(heading.id)}
              className="block w-full truncate rounded px-2 py-1 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
              style={{ paddingLeft: `${(heading.depth - 1) * 12 + 8}px` }}
            >
              {heading.text}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}

function MarkdownTable({ children }: { children: React.ReactNode }): React.JSX.Element {
  const tableRef = useRef<HTMLTableElement>(null)
  const [copied, setCopied] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)
  const [canExpand, setCanExpand] = useState(false)

  const handleCopy = async () => {
    const tableText = tableRef.current?.innerText
    if (!tableText) return

    try {
      await navigator.clipboard.writeText(tableText)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      console.error('Failed to copy table:', error)
    }
  }

  const maxHeightCollapsed = 320
  // Measure content height to show expand button dynamically
  useEffect(() => {
    if (tableRef.current) {
      setCanExpand(tableRef.current.scrollHeight > maxHeightCollapsed)
    }
  }, [children, maxHeightCollapsed])

  return (
    <div className="group/table relative my-5 w-full min-w-0 rounded-md border border-border/80 bg-panel/30 shadow-sm overflow-hidden">
      {/* Control Buttons (Expand/Collapse & Copy) */}
      <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1.5 opacity-60 group-hover/table:opacity-100 hover:opacity-100 transition-opacity">
        {canExpand && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setIsExpanded((prev) => !prev)}
                className="rounded-md border border-border/70 bg-panel/90 p-1.5 text-muted-foreground shadow-sm hover:text-foreground"
                aria-label={isExpanded ? 'Collapse table height' : 'Expand table height'}
              >
                {isExpanded ? (
                  <Minimize2 className="size-3.5" />
                ) : (
                  <Maximize2 className="size-3.5" />
                )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" align="center" className="text-[10px] px-2 py-1">
              {isExpanded ? 'Collapse table' : 'Expand table'}
            </TooltipContent>
          </Tooltip>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy table"
              className="rounded-md border border-border/70 bg-panel/90 p-1.5 text-muted-foreground shadow-sm hover:text-foreground"
            >
              {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" align="center" className="text-[10px] px-2 py-1">
            {copied ? 'Copied!' : 'Copy table'}
          </TooltipContent>
        </Tooltip>
      </div>

      <HorizontalOverflow
        ariaLabel="Scrollable table"
        className="rounded-[inherit] transition-all duration-200"
        style={isExpanded ? undefined : { maxHeight: `${maxHeightCollapsed}px` }}
      >
        <table
          ref={tableRef}
          className="w-full min-w-[48rem] border-separate border-spacing-0 text-[13px] leading-5 text-muted-foreground"
        >
          {children}
        </table>
      </HorizontalOverflow>

      {/* Bottom Fade Gradient for Collapsed Preview */}
      {canExpand && !isExpanded && (
        <div className="pointer-events-none absolute bottom-0 inset-x-0 h-8 bg-gradient-to-t from-panel/90 to-transparent z-10" />
      )}
    </div>
  )
}

/**
 * Renders parsed Markdown content using ReactMarkdown with support for custom code fence dispatches.
 */
export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  searchKeyword = ''
}: MarkdownRendererProps) {
  const normalizedContent = useMemo(() => normalizeShortPathFences(content), [content])
  const reactId = useId().replace(/:/g, '')
  const headings = useMemo(
    () => extractMarkdownHeadings(normalizedContent, `response-${reactId}`),
    [normalizedContent, reactId]
  )
  const headingRenderCounts = new Map<string, number>()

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

  return (
    <div className="min-w-0 max-w-none text-[15px] leading-7 text-muted-foreground">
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
              className="scroll-mt-20 mt-6 mb-3 max-w-[76ch] text-[1.375rem] font-semibold leading-8 text-foreground first:mt-0"
            >
              {highlightReactNode(children, searchKeyword)}
            </h1>
          ),
          h2: ({ node, children }) => (
            <h2
              id={resolveHeadingId(children, node)}
              className="scroll-mt-20 mt-5 mb-2.5 max-w-[76ch] text-lg font-semibold leading-7 text-foreground first:mt-0"
            >
              {highlightReactNode(children, searchKeyword)}
            </h2>
          ),
          h3: ({ node, children }) => (
            <h3
              id={resolveHeadingId(children, node)}
              className="scroll-mt-20 mt-4 mb-2 max-w-[76ch] text-base font-semibold leading-6 text-foreground"
            >
              {highlightReactNode(children, searchKeyword)}
            </h3>
          ),

          // Paragraphs
          p: ({ children }) => (
            <p className="mb-3 max-w-[76ch] leading-[1.65] text-muted-foreground last:mb-0">
              {highlightReactNode(children, searchKeyword)}
            </p>
          ),

          // Dispatch code blocks
          code: ({ inline, className, children }: any) => {
            const match = /language-(\w+)/.exec(className || '')
            const language = match ? match[1] : ''

            const codeString = useMemo(() => {
              if (inline) return ''
              return extractTextFromChildren(children).replace(/\n$/, '')
            }, [children, inline])

            const isRichVisual =
              language && ['mermaid', 'chart', 'chartjs'].includes(language.toLowerCase())

            if (isRichVisual && !inline) {
              return (
                <RichFenceBlock language={language} source={codeString}>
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
            <ul className="mb-3 max-w-[76ch] list-disc space-y-1 pl-5 text-muted-foreground marker:text-accent">
              {children}
            </ul>
          ),
          ol: ({ children }) => (
            <ol className="mb-3 max-w-[76ch] list-decimal space-y-1 pl-5 text-muted-foreground marker:font-medium marker:text-foreground/70">
              {children}
            </ol>
          ),
          li: ({ children }) => (
            <li className="pl-1 leading-[1.65] text-muted-foreground">
              {highlightReactNode(children, searchKeyword)}
            </li>
          ),

          // Blockquotes
          blockquote: ({ children }) => (
            <blockquote className="my-4 max-w-[76ch] rounded-r-md border-l-2 border-accent bg-muted/35 py-2.5 pr-4 pl-4 text-muted-foreground [&>p]:mb-0">
              {highlightReactNode(children, searchKeyword)}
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
              {highlightReactNode(children, searchKeyword)}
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
              {highlightReactNode(children, searchKeyword)}
            </th>
          ),
          td: ({ children }) => (
            <td className="min-w-40 border-b border-border/50 px-3.5 py-2.5 align-top text-foreground/80 last:border-r-0 first:min-w-36 [&+&]:border-l [&+&]:border-border/40">
              {highlightReactNode(children, searchKeyword)}
            </td>
          ),

          // Horizontal rule
          hr: () => <hr className="my-4 max-w-[76ch] border-border/60" />,

          // Strong & emphasis
          strong: ({ children }) => (
            <strong className="font-semibold text-foreground">
              {highlightReactNode(children, searchKeyword)}
            </strong>
          ),
          em: ({ children }) => (
            <em className="italic text-muted-foreground">
              {highlightReactNode(children, searchKeyword)}
            </em>
          )
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  )
})
