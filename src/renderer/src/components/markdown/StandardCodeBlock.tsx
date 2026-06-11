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
      <code className="bg-muted text-accent px-1.5 py-0.5 rounded text-sm font-mono break-words whitespace-pre-wrap">
        {children}
      </code>
    )
  }

  const isCodeOrConfig = language && !['text', 'plain', 'txt'].includes(language.toLowerCase())

  if (!isCodeOrConfig) {
    return (
      <pre className="p-3 my-2 overflow-x-auto rounded-lg bg-code/50 border border-code-border/80 text-code-foreground font-mono text-sm leading-relaxed select-all">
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
    <div className="relative mb-4 rounded-lg overflow-hidden bg-code border border-code-border">
      {/* Language label */}
      {language && (
        <div className="absolute top-2 right-2 text-xs text-muted-foreground font-mono bg-muted px-2 py-1 rounded select-none">
          {language}
        </div>
      )}

      {/* Copy button with feedback */}
      <button
        onClick={handleCopy}
        className={`absolute top-2 left-2 text-xs px-3 py-1.5 rounded transition-all cursor-pointer select-none ${
          copied
            ? 'bg-accent text-accent-foreground shadow-sm'
            : 'bg-muted hover:bg-secondary text-foreground'
        }`}
        title="Copy code"
      >
        {copied ? '✓ Copied!' : 'Copy'}
      </button>

      {/* Code content - allow text selection */}
      <pre className="p-4 pt-10 overflow-x-auto select-all">
        <code className={`language-${language} text-sm text-code-foreground font-mono`}>
          {children}
        </code>
      </pre>
    </div>
  )
}
