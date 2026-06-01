import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/atom-one-dark.css'

interface Props {
  content: string
}

// Extract plain text from React children (handles syntax-highlighted code)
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

function MarkdownResponse({ content }: Props): React.JSX.Element {
  const normalizedContent = React.useMemo(() => normalizeShortPathFences(content), [content])

  return (
    <div className="prose prose-invert max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        skipHtml={true}
        components={{
          // Headings
          h1: ({ children }) => (
            <h1 className="text-2xl font-bold text-foreground mt-4 mb-2">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-xl font-bold text-foreground mt-3 mb-2">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-lg font-bold text-foreground mt-2 mb-1">{children}</h3>
          ),

          // Paragraphs
          p: ({ children }) => (
            <p className="text-muted-foreground mb-3 leading-relaxed">{children}</p>
          ),

          // Code blocks with copy button
          code: ({ inline, className, children }: any) => {
            const match = /language-(\w+)/.exec(className || '')
            const language = match ? match[1] : ''

            // Extract plain text from syntax-highlighted children
            const codeString = React.useMemo(() => {
              if (inline) return ''
              return extractTextFromChildren(children).replace(/\n$/, '')
            }, [children, inline])

            const [copied, setCopied] = React.useState(false)
            const isInlineCode =
              inline === true || (!className && codeString.length > 0 && !codeString.includes('\n'))

            if (isInlineCode) {
              return (
                <code className="bg-muted text-accent px-1.5 py-0.5 rounded text-sm font-mono">
                  {children}
                </code>
              )
            }

            const isCodeOrConfig =
              language && !['text', 'plain', 'txt'].includes(language.toLowerCase())

            if (!isCodeOrConfig) {
              return (
                <pre className="p-3 my-2 overflow-x-auto rounded-lg bg-code/50 border border-code-border/80 text-code-foreground font-mono text-sm leading-relaxed">
                  <code>{children}</code>
                </pre>
              )
            }

            const handleCopy = () => {
              navigator.clipboard.writeText(codeString)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            }

            return (
              <div className="relative mb-4 rounded-lg overflow-hidden bg-code border border-code-border">
                {/* Language label */}
                {language && (
                  <div className="absolute top-2 right-2 text-xs text-muted-foreground font-mono bg-muted px-2 py-1 rounded">
                    {language}
                  </div>
                )}

                {/* Copy button with feedback */}
                <button
                  onClick={handleCopy}
                  className={`absolute top-2 left-2 text-xs px-3 py-1.5 rounded transition-all ${
                    copied
                      ? 'bg-accent text-accent-foreground'
                      : 'bg-muted hover:bg-secondary text-foreground'
                  }`}
                  title="Copy code"
                >
                  {copied ? '✓ Copied!' : 'Copy'}
                </button>

                {/* Code content - prevent text selection of explanation */}
                <pre className="p-4 pt-10 overflow-x-auto select-all">
                  <code className={`language-${language} text-sm text-code-foreground font-mono`}>
                    {children}
                  </code>
                </pre>
              </div>
            )
          },

          // Lists
          ul: ({ children }) => (
            <ul className="list-disc pl-6 text-muted-foreground mb-3 space-y-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal pl-6 text-muted-foreground mb-3 space-y-1">{children}</ol>
          ),
          li: ({ children }) => <li className="text-muted-foreground">{children}</li>,

          // Blockquotes
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-accent pl-4 py-2 my-3 text-muted-foreground italic bg-code/50 rounded">
              {children}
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
              {children}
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
          td: ({ children }) => <td className="border border-border px-3 py-2">{children}</td>,

          // Horizontal rule
          hr: () => <hr className="my-4 border-border" />,

          // Strong & emphasis
          strong: ({ children }) => (
            <strong className="font-bold text-foreground">{children}</strong>
          ),
          em: ({ children }) => <em className="italic text-muted-foreground">{children}</em>
        }}
      >
        {normalizedContent}
      </ReactMarkdown>
    </div>
  )
}

export default React.memo(MarkdownResponse)
