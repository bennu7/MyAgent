import React, { useState, useMemo } from 'react'

interface StandardCodeBlockProps {
  inline?: boolean
  className?: string
  children: React.ReactNode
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

/**
 * Standard code block renderer supporting copy-to-clipboard, language badges, and styling.
 */
export function StandardCodeBlock({ inline, className, children }: StandardCodeBlockProps) {
  const match = /language-(\w+)/.exec(className || '')
  const language = match ? match[1] : ''

  const codeString = useMemo(() => {
    if (inline) return ''
    return extractTextFromChildren(children).replace(/\n$/, '')
  }, [children, inline])

  const [copied, setCopied] = useState(false)

  const isInlineCode =
    inline === true || (!className && codeString.length > 0 && !codeString.includes('\n'))

  if (isInlineCode) {
    return (
      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.875em] text-accent [box-decoration-break:clone]">
        {children}
      </code>
    )
  }

  const isCodeOrConfig = language && !['text', 'plain', 'txt'].includes(language.toLowerCase())

  if (!isCodeOrConfig) {
    return (
      <pre className="my-4 overflow-x-auto rounded-md border border-code-border/80 bg-code/50 p-3 font-mono text-[13px] leading-6 text-code-foreground select-all">
        <code>{children}</code>
      </pre>
    )
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeString)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy code:', err)
    }
  }

  return (
    <div className="relative my-5 overflow-hidden rounded-md border border-code-border bg-code">
      {/* Language label */}
      {language && (
        <div className="absolute top-2 right-2 rounded bg-muted px-2 py-1 font-mono text-[10px] uppercase text-muted-foreground select-none">
          {language}
        </div>
      )}

      {/* Copy button with feedback */}
      <button
        onClick={handleCopy}
        className={`absolute top-2 left-2 cursor-pointer rounded px-2 py-1 text-[10px] font-medium transition-all select-none ${
          copied
            ? 'bg-accent text-accent-foreground shadow-sm'
            : 'bg-muted hover:bg-secondary text-foreground'
        }`}
        title="Copy code"
      >
        {copied ? '✓ Copied!' : 'Copy'}
      </button>

      {/* Code content - allow text selection */}
      <pre className="overflow-x-auto p-4 pt-10 select-all">
        <code
          className={`language-${language} font-mono text-[13px] leading-6 text-code-foreground`}
        >
          {children}
        </code>
      </pre>
    </div>
  )
}
