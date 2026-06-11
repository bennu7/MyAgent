import React, { useMemo, memo } from 'react'
import ReactMarkdown from 'react-markdown'
import { highlightReactNode } from '../../lib/highlight'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/atom-one-dark.css'
import { StandardCodeBlock } from './StandardCodeBlock'
import { RichFenceBlock } from './RichFenceBlock'

export interface MarkdownRendererProps {
  content: string
  searchKeyword?: string
}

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

/**
 * Renders parsed Markdown content using ReactMarkdown with support for custom code fence dispatches.
 */
export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  searchKeyword = ''
}: MarkdownRendererProps) {
  const normalizedContent = useMemo(() => normalizeShortPathFences(content), [content])

  return (
    <div className="prose prose-invert max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        skipHtml={true}
        components={{
          // Headings
          h1: ({ children }) => (
            <h1 className="text-2xl font-bold text-foreground mt-4 mb-2">
              {highlightReactNode(children, searchKeyword)}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-xl font-bold text-foreground mt-3 mb-2">
              {highlightReactNode(children, searchKeyword)}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-lg font-bold text-foreground mt-2 mb-1">
              {highlightReactNode(children, searchKeyword)}
            </h3>
          ),

          // Paragraphs
          p: ({ children }) => (
            <p className="text-muted-foreground mb-3 leading-relaxed">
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
            <ul className="list-disc pl-6 text-muted-foreground mb-3 space-y-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-6 text-muted-foreground mb-3 space-y-1">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="text-muted-foreground">{highlightReactNode(children, searchKeyword)}</li>
          ),

          // Blockquotes
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-accent pl-4 py-2 my-3 text-muted-foreground italic bg-code/50 rounded">
              {highlightReactNode(children, searchKeyword)}
            </blockquote>
          ),

          // Links
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:text-accent/80 underline"
            >
              {highlightReactNode(children, searchKeyword)}
            </a>
          ),

          // Tables
          table: ({ children }) => (
            <div className="overflow-x-auto mb-4">
              <table className="border-collapse border border-border text-sm text-muted-foreground">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-muted border-b border-border">{children}</thead>
          ),
          tbody: ({ children }) => <tbody>{children}</tbody>,
          tr: ({ children }) => <tr className="border-b border-border">{children}</tr>,
          th: ({ children }) => (
            <th className="border border-border px-3 py-2 text-left font-semibold text-foreground">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-border px-3 py-2">
              {highlightReactNode(children, searchKeyword)}
            </td>
          ),

          // Horizontal rule
          hr: () => <hr className="my-4 border-border" />,

          // Strong & emphasis
          strong: ({ children }) => (
            <strong className="font-bold text-foreground">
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
