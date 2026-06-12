import React, { useState, useCallback } from 'react'
import { Check, Copy, Pencil } from 'lucide-react'
import { Message } from '../../types/chat'
import { MESSAGE_ACTION_BTN_CLASS } from './message-item-utils'

interface CopyProps {
  content: string
  className?: string
}

export function CopyMessageButton({ content, className = '' }: CopyProps): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  const canCopy = content.trim().length > 0

  const handleCopy = useCallback(async () => {
    if (!canCopy) return
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (error) {
      console.error('Failed to copy message:', error)
    }
  }, [canCopy, content])

  return (
    <button
      type="button"
      onClick={handleCopy}
      disabled={!canCopy}
      title={copied ? 'Copied' : 'Copy message'}
      aria-label={copied ? 'Copied' : 'Copy message'}
      className={`${MESSAGE_ACTION_BTN_CLASS} ${className}`}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}

interface ActionsProps {
  msg: Message
  isLoading: boolean
  onEditMessage?: (messageId: string, newContent: string) => void
  onStartEdit: () => void
}

export function MessageActions({
  msg,
  isLoading,
  onEditMessage,
  onStartEdit
}: ActionsProps): React.JSX.Element {
  return (
    <div
      className={`flex items-center gap-1 w-full ${
        msg.role === 'user' ? 'justify-start' : 'justify-end'
      }`}
    >
      {msg.role === 'user' && onEditMessage && !msg.isCompacted && (
        <button
          type="button"
          onClick={onStartEdit}
          disabled={isLoading}
          title="Edit message"
          aria-label="Edit message"
          className={MESSAGE_ACTION_BTN_CLASS}
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
      {(msg.role === 'user' || msg.role === 'assistant') && (
        <CopyMessageButton content={msg.content} />
      )}
    </div>
  )
}
