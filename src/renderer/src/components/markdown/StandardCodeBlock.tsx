import React, { useState, useMemo } from 'react'
import { Check, Copy } from 'lucide-react'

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
      <pre className="my-4 w-full overflow-x-auto rounded-lg border border-code-border/80 bg-code/50 p-3 font-mono text-[13px] leading-6 text-code-foreground select-all">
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
    <div className="group/code my-4 w-full overflow-hidden rounded-lg border border-code-border bg-code">
      {/* Header bar: language label + copy action */}
      <div className="flex items-center justify-between border-b border-code-border/60 bg-foreground/[0.03] px-3 py-1.5">
        <span className="font-mono text-[10px] font-medium uppercase tracking-wide text-muted-foreground select-none">
          {language || 'code'}
        </span>
        <button
          onClick={handleCopy}
          className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground select-none"
          title="Copy code"
        >
          {copied ? (
            <>
              <Check className="size-3 text-success" />
              Copied
            </>
          ) : (
            <>
              <Copy className="size-3" />
              Copy
            </>
          )}
        </button>
      </div>

      {/* Code content - allow text selection */}
      <pre className="overflow-x-auto p-4 select-all">
        <code
          className={`language-${language} font-mono text-[13px] leading-6 text-code-foreground`}
        >
          {children}
        </code>
      </pre>
    </div>
  )
}
