import React, { memo, useState, useCallback } from 'react'
import { Message, ToolCall } from '../../types/chat'
import ToolCallsAccordion from '../ToolCallsAccordion'
import { MessageSummaryBlock } from './MessageSummaryBlock'
import { MessageReasoningBlock } from './MessageReasoningBlock'
import { MessageContentBlock } from './MessageContentBlock'
import { MessageActions } from './MessageActions'

interface Props {
  msg: Message
  toolCalls?: ToolCall[]
  isLoading?: boolean
  onEditMessage?: (messageId: string, newContent: string) => void
  onPreviewImage?: (src: string, alt?: string) => void
}

const MessageItem = memo(function MessageItem({
  msg,
  toolCalls,
  isLoading = false,
  onEditMessage,
  onPreviewImage
}: Props): React.JSX.Element {
  const [isEditing, setIsEditing] = useState(false)
  const [editText, setEditText] = useState(msg.content)

  const handleStartEdit = useCallback(() => {
    if (isLoading || !onEditMessage) return
    setEditText(msg.content)
    setIsEditing(true)
  }, [isLoading, onEditMessage, msg.content])

  const handleCancelEdit = useCallback(() => {
    setEditText(msg.content)
    setIsEditing(false)
  }, [msg.content])

  const handleSaveEdit = useCallback(() => {
    const trimmed = editText.trim()
    if (!trimmed || !onEditMessage) return
    onEditMessage(msg.id, trimmed)
    setIsEditing(false)
  }, [editText, onEditMessage, msg.id])

  if (msg.isSummary) {
    return <MessageSummaryBlock msg={msg} />
  }

  return (
    <div
      id={`msg-${msg.id}`}
      data-role={msg.role}
      className={`flex max-w-[72rem] mx-auto min-w-0 ${msg.role === 'user' ? 'justify-end' : 'justify-start'} w-full`}
    >
      {msg.role === 'tool' ? (
        <div className="max-w-[80%] rounded-lg border border-border/60 bg-foreground/[0.03] px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            {msg.toolStatus === 'executing' ? (
              <span className="size-1.5 rounded-full bg-warning animate-pulse" aria-hidden />
            ) : (
              <span className="size-1.5 rounded-full bg-success" aria-hidden />
            )}
            <span className="font-mono font-medium text-foreground">{msg.toolName}</span>
            <span className="text-muted-foreground/80">
              {msg.toolStatus === 'executing' ? 'running' : 'done'}
            </span>
            <span className="ml-auto shrink-0 text-[10px] tabular-nums text-muted-foreground/60">
              step {msg.step}
            </span>
          </div>
          {msg.toolArgs && (
            <div className="mt-1 truncate font-mono text-[10px] text-muted-foreground/70">
              {JSON.stringify(msg.toolArgs)}
            </div>
          )}
          {msg.toolStatus === 'completed' && msg.content && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                Show result
              </summary>
              <pre className="mt-1 max-h-32 overflow-auto rounded-md bg-foreground/[0.04] p-2 text-[10px] text-foreground/90">
                {msg.content}
              </pre>
            </details>
          )}
        </div>
      ) : (
        <div
          className={`group flex flex-col gap-1 min-w-0 ${
            msg.role === 'user'
              ? `${isEditing ? 'w-full' : 'max-w-[80%]'} items-start`
              : 'w-full max-w-[88rem] self-center items-start'
          }`}
        >
          {msg.role === 'assistant' &&
            ((msg.reasoningParts && msg.reasoningParts.length > 0) || msg.reasoning) && (
              <MessageReasoningBlock
                reasoningParts={
                  msg.reasoningParts || [
                    {
                      id: 'legacy-reasoning',
                      step: 0,
                      kind: 'provider_reasoning',
                      content: msg.reasoning || ''
                    }
                  ]
                }
                isThinking={isLoading && !msg.content.trim()}
                toolCallCount={toolCalls?.length ?? 0}
                responseDurationMs={msg.responseDurationMs}
              />
            )}

          {msg.role === 'assistant' && toolCalls && toolCalls.length > 0 && (
            <ToolCallsAccordion toolCalls={toolCalls} isStreaming={isLoading} />
          )}

          {msg.role === 'assistant' ? (
            <div className="w-full max-w-[46rem]">
              <MessageContentBlock
                msg={msg}
                isLoading={isLoading}
                isEditing={isEditing}
                editText={editText}
                setEditText={setEditText}
                handleCancelEdit={handleCancelEdit}
                handleSaveEdit={handleSaveEdit}
                onPreviewImage={onPreviewImage}
              />
              {!isEditing && (
                <MessageActions
                  msg={msg}
                  isLoading={isLoading}
                  onEditMessage={onEditMessage}
                  onStartEdit={handleStartEdit}
                />
              )}
            </div>
          ) : (
            <>
              <MessageContentBlock
                msg={msg}
                isLoading={isLoading}
                isEditing={isEditing}
                editText={editText}
                setEditText={setEditText}
                handleCancelEdit={handleCancelEdit}
                handleSaveEdit={handleSaveEdit}
                onPreviewImage={onPreviewImage}
              />
              {!isEditing && (
                <MessageActions
                  msg={msg}
                  isLoading={isLoading}
                  onEditMessage={onEditMessage}
                  onStartEdit={handleStartEdit}
                />
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
})

export default MessageItem
