import React from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeHighlight from 'rehype-highlight'
import 'highlight.js/styles/atom-one-dark.css'

interface Props {
  content: string
}

// Sanitize content: convert single backticks to proper formatting
// Only keep triple backticks (code blocks) and double backticks as-is
function sanitizeMarkdown(text: string): string {
  // Find all code blocks (triple backticks)
  const codeBlockRegex = /```[\s\S]*?```/g
  const codeBlocks = text.match(codeBlockRegex) || []

  // Replace code blocks with placeholders
  let sanitized = text
  codeBlocks.forEach((block, index) => {
    sanitized = sanitized.replace(block, `__CODE_BLOCK_${index}__`)
  })

  // Replace single backticks with nothing (remove them)
  // But keep double backticks and triple backticks
  sanitized = sanitized.replace(/(?<!`)`(?!`)/g, '')

  // Restore code blocks
  codeBlocks.forEach((block, index) => {
    sanitized = sanitized.replace(`__CODE_BLOCK_${index}__`, block)
  })

  return sanitized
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

export default function MarkdownResponse({ content }: Props): React.JSX.Element {
  const sanitizedContent = sanitizeMarkdown(content)

  return (
    <div className="prose prose-invert max-w-none">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        skipHtml={true}
        components={{
          // Headings
          h1: ({ children }) => (
            <h1 className="text-2xl font-bold text-zinc-100 mt-4 mb-2">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-xl font-bold text-zinc-100 mt-3 mb-2">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-lg font-bold text-zinc-100 mt-2 mb-1">{children}</h3>
          ),

          // Paragraphs
          p: ({ children }) => (
            <p className="text-zinc-300 mb-3 leading-relaxed">{children}</p>
          ),

          // Code blocks with copy button
          code: ({ inline, className, children }: any) => {
            const match = /language-(\w+)/.exec(className || '')
            const language = match ? match[1] : ''

            if (inline) {
              return (
                <code className="bg-zinc-800 text-emerald-400 px-1.5 py-0.5 rounded text-sm font-mono">
                  {children}
                </code>
              )
            }

            // Extract plain text from syntax-highlighted children
            const codeString = extractTextFromChildren(children).replace(/\n$/, '')
            const [copied, setCopied] = React.useState(false)

            const handleCopy = () => {
              navigator.clipboard.writeText(codeString)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            }

            return (
              <div className="relative mb-4 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800">
                {/* Language label */}
                {language && (
                  <div className="absolute top-2 right-2 text-xs text-zinc-500 font-mono bg-zinc-800 px-2 py-1 rounded">
                    {language}
                  </div>
                )}

                {/* Copy button with feedback */}
                <button
                  onClick={handleCopy}
                  className={`absolute top-2 left-2 text-xs px-3 py-1.5 rounded transition-all ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100'
                  }`}
                  title="Copy code"
                >
                  {copied ? '✓ Copied!' : 'Copy'}
                </button>

                {/* Code content - prevent text selection of explanation */}
                <pre className="p-4 pt-10 overflow-x-auto select-all">
                  <code className={`language-${language} text-sm text-zinc-300 font-mono`}>
                    {children}
                  </code>
                </pre>
              </div>
            )
          },

          // Lists
          ul: ({ children }) => (
            <ul className="list-disc list-inside text-zinc-300 mb-3 space-y-1">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal list-inside text-zinc-300 mb-3 space-y-1">{children}</ol>
          ),
          li: ({ children }) => (
            <li className="text-zinc-300">{children}</li>
          ),

          // Blockquotes
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-emerald-500 pl-4 py-2 my-3 text-zinc-400 italic bg-zinc-900/50 rounded">
              {children}
            </blockquote>
          ),

          // Links
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-400 hover:text-emerald-300 underline"
            >
              {children}
            </a>
          ),

          // Tables
          table: ({ children }) => (
            <div className="overflow-x-auto mb-4">
              <table className="border-collapse border border-zinc-700 text-sm text-zinc-300">
                {children}
              </table>
            </div>
          ),
          thead: ({ children }) => (
            <thead className="bg-zinc-800 border-b border-zinc-700">{children}</thead>
          ),
          tbody: ({ children }) => <tbody>{children}</tbody>,
          tr: ({ children }) => <tr className="border-b border-zinc-700">{children}</tr>,
          th: ({ children }) => (
            <th className="border border-zinc-700 px-3 py-2 text-left font-semibold text-zinc-200">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-zinc-700 px-3 py-2">{children}</td>
          ),

          // Horizontal rule
          hr: () => <hr className="my-4 border-zinc-700" />,

          // Strong & emphasis
          strong: ({ children }) => <strong className="font-bold text-zinc-100">{children}</strong>,
          em: ({ children }) => <em className="italic text-zinc-300">{children}</em>,
        }}
      >
        {sanitizedContent}
      </ReactMarkdown>
    </div>
  )
}
