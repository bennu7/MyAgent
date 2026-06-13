import React, { useState, useMemo } from 'react'
import { Check, Copy } from 'lucide-react'
import { extractTextFromChildren } from '../../lib/markdown-utils'

interface StandardCodeBlockProps {
  inline?: boolean
  className?: string
  children: React.ReactNode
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

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeString)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy code:', err)
    }
  }

  if (!isCodeOrConfig) {
    return (
      <div className="group/code my-4 w-full overflow-hidden rounded-lg border border-code-border/80 bg-code/50">
        <div className="flex items-center justify-between border-b border-code-border/60 bg-foreground/[0.03] px-3 py-1.5">
          <span className="font-mono text-[10px] font-medium uppercase tracking-wide text-muted-foreground select-none">
            {language || 'text'}
          </span>
          <button
            onClick={handleCopy}
            className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground select-none"
            title="Copy text"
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
        <pre className="overflow-x-auto p-3 font-mono text-[13px] leading-6 text-code-foreground">
          <code>{children}</code>
        </pre>
      </div>
    )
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
      <pre className="overflow-x-auto p-4">
        <code
          className={`language-${language} font-mono text-[13px] leading-6 text-code-foreground`}
        >
          {children}
        </code>
      </pre>
    </div>
  )
}
