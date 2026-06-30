import React, { memo, useState, useCallback, useMemo } from 'react'
import { Message, ToolCall, ImageAttachment } from '@renderer/types/chat'
import SubtaskProgress from './SubtaskProgress'
import { MessageSummaryBlock } from './MessageSummaryBlock'
import { AgentTimeline } from './AgentTimeline'
import { MessageContentBlock } from './MessageContentBlock'
import { MessageActions } from './MessageActions'

interface Props {
  msg: Message
  toolCalls?: ToolCall[]
  isLoading?: boolean
  isStreaming?: boolean
  onEditMessage?: (messageId: string, newContent: string, attachments?: ImageAttachment[]) => void
  onPreviewImage?: (src: string, alt?: string) => void
  projectPath?: string
}

/**
 * Shared column width so user bubbles, AI content, and the agent timeline all
 * line up vertically. Comfortable reading width that still leaves breathing
 * room on ultrawide screens.
 */
const CONTENT_COLUMN_CLASS = 'max-w-[44rem]'
const MESSAGE_ROW_CLASS = 'max-w-5xl mx-auto min-w-0 w-full'

const MessageItem = memo(
  function MessageItem({
    msg,
    toolCalls,
    isLoading = false,
    isStreaming = false,
    onEditMessage,
    onPreviewImage,
    projectPath
  }: Props): React.JSX.Element {
    const [isEditing, setIsEditing] = useState(false)
    const [editText, setEditText] = useState(msg.content)
    const [editAttachments, setEditAttachments] = useState<ImageAttachment[]>([])

    const initialAttachments = useMemo(() => {
      if (msg.attachments && msg.attachments.length > 0) {
        return msg.attachments
      }
      if (msg.contentParts && msg.contentParts.length > 0) {
        return msg.contentParts
          .filter((p) => p.type === 'image')
          .map((p: any, idx) => ({
            id: p.id || crypto.randomUUID(),
            name: p.fileName || `Image ${idx + 1}`,
            mimeType: p.mimeType || 'image/webp',
            size: p.size || 0,
            dataUrl: p.data.startsWith('data:')
              ? p.data
              : `data:${p.mimeType || 'image/webp'};base64,${p.data}`
          }))
      }
      return []
    }, [msg.attachments, msg.contentParts])

    const handleStartEdit = useCallback(() => {
      if (isLoading || !onEditMessage) return
      setEditText(msg.content)
      setEditAttachments(initialAttachments)
      setIsEditing(true)
    }, [isLoading, onEditMessage, msg.content, initialAttachments])

    const handleCancelEdit = useCallback(() => {
      setEditText(msg.content)
      setEditAttachments([])
      setIsEditing(false)
    }, [msg.content])

    const handleSaveEdit = useCallback(() => {
      const trimmed = editText.trim()
      const hasAttachments = editAttachments.length > 0
      if ((!trimmed && !hasAttachments) || !onEditMessage) return
      onEditMessage(msg.id, trimmed, editAttachments)
      setIsEditing(false)
    }, [editText, editAttachments, onEditMessage, msg.id])

    if (msg.isSummary) {
      return <MessageSummaryBlock msg={msg} />
    }

    // Tool messages render inline as small status pills, sharing the column width.
    if (msg.role === 'tool') {
      return (
        <div id={`msg-${msg.id}`} data-role={msg.role} className={`flex ${MESSAGE_ROW_CLASS}`}>
          <div className={CONTENT_COLUMN_CLASS}>
            <div className="rounded-lg border border-border/60 bg-foreground/[0.03] px-3 py-2 text-xs">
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
          </div>
        </div>
      )
    }

    const hasReasoning =
      msg.role === 'assistant' &&
      ((msg.reasoningParts && msg.reasoningParts.length > 0) || msg.reasoning)
    const hasToolCalls = msg.role === 'assistant' && toolCalls && toolCalls.length > 0
    const hasSubtasks = msg.role === 'assistant' && msg.subtasks && msg.subtasks.length > 0

    const reasoningParts =
      msg.reasoningParts ||
      (msg.reasoning
        ? [
            {
              id: 'legacy-reasoning',
              step: 0,
              kind: 'provider_reasoning' as const,
              content: msg.reasoning
            }
          ]
        : [])

    return (
      <div
        id={`msg-${msg.id}`}
        data-role={msg.role}
        className={`flex ${MESSAGE_ROW_CLASS} px-1 ${
          msg.role === 'user' ? 'justify-end' : 'justify-start'
        }`}
      >
        <div
          className={`group flex min-w-0 flex-col ${
            msg.role === 'user'
              ? `${isEditing ? 'w-full' : 'max-w-lg'} items-end`
              : `w-full ${CONTENT_COLUMN_CLASS} items-start`
          }`}
        >
          {/* Unified thinking + tool calls timeline for assistant messages */}
          {msg.role === 'assistant' && (hasReasoning || hasToolCalls) && (
            <div className="w-full mb-1">
              <AgentTimeline
                reasoningParts={reasoningParts}
                toolCalls={toolCalls ?? []}
                isThinking={isStreaming && !msg.content.trim()}
                isStreaming={isStreaming}
                responseDurationMs={msg.responseDurationMs}
              />
            </div>
          )}

          {hasSubtasks && <SubtaskProgress subtasks={msg.subtasks!} />}

          <MessageContentBlock
            msg={msg}
            isLoading={isLoading}
            isStreaming={isStreaming}
            isEditing={isEditing}
            editText={editText}
            setEditText={setEditText}
            editAttachments={editAttachments}
            setEditAttachments={setEditAttachments}
            handleCancelEdit={handleCancelEdit}
            handleSaveEdit={handleSaveEdit}
            onPreviewImage={onPreviewImage}
            projectPath={projectPath}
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
      </div>
    )
  },
  (prev, next) => {
    // If the message is currently streaming, or has just finished streaming, we must re-render
    if (prev.isStreaming || next.isStreaming) {
      return false
    }

    return (
      prev.msg.id === next.msg.id &&
      prev.msg.content === next.msg.content &&
      prev.msg.role === next.msg.role &&
      prev.msg.isCompacted === next.msg.isCompacted &&
      prev.msg.toolStatus === next.msg.toolStatus &&
      prev.isLoading === next.isLoading &&
      prev.toolCalls === next.toolCalls &&
      prev.msg.subtasks === next.msg.subtasks &&
      prev.msg.reasoning === next.msg.reasoning &&
      prev.onEditMessage === next.onEditMessage &&
      prev.onPreviewImage === next.onPreviewImage &&
      prev.projectPath === next.projectPath
    )
  }
)

export default MessageItem
