import AgentDropdown from '../dropdowns/AgentDropdown'
import ModelDropdown from '../dropdowns/ModelDropdown'
import TerminalBindingDropdown from '../dropdowns/TerminalBindingDropdown'
import PlaybookDropdown from '../dropdowns/PlaybookDropdown'
import TokenUsageIndicator from './TokenUsageIndicator'
import GitChangesBadge from './GitChangesBadge'
import { useAgents } from '../../hooks/useStores'
import type { ImageAttachment } from '../../types/chat'
import { ImageAttachmentStrip } from './ImageAttachmentStrip'
import { ArrowUp, Paperclip, Square } from 'lucide-react'
import { useChatSessionStore } from '../../stores/chat-session-store'
import { useGitChangesSummary } from '@renderer/hooks/shell/useGitChangesSummary'

interface SessionTokenBase {
  baseTokens: number
  contextLimit: number
  budget: number
}

interface TokenUsage {
  inputTokens: number
  outputTokens: number
}

interface Props {
  input: string
  isLoading: boolean
  inputTokenEstimate: number
  sessionTokenBase: SessionTokenBase | null
  lastTokenUsage: TokenUsage | null
  selectedModel: string
  availableModels: any[]
  activeSessionId?: string | null
  isScrolled?: boolean
  onInputChange: (val: string) => void
  onSend: (overrideValue?: string, attachmentsToSend?: ImageAttachment[]) => void
  onCancel: () => void
  setOpenDropdown: (type: 'agent' | 'model' | 'terminal' | 'playbook' | null) => void
  recommendedTier?: 'fast' | 'standard' | 'powerful' | null
  taskType?: string | null
  attachments: ImageAttachment[]
  onRemoveAttachment: (id: string) => void
  onPreviewAttachment: (attachment: ImageAttachment) => void
  onPasteImage: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void
  onAddFiles: (files: File[]) => void
  attachmentError?: string | null
  projectPath?: string
  onOpenChangesPanel?: () => void
  /** Switch right-dock to the selected bound terminal. */
  onSelectBoundTerminal?: (terminalSessionId: string) => void
  /** Open terminal dock when the project has no active PTYs. */
  onRequestTerminalDock?: () => void
}

import { useState, useEffect, useRef, useCallback } from 'react'
import { SLASH_COMMANDS } from '../../constants/slash-commands'
import { useMentionPicker } from '../../hooks/chat/useMentionPicker'
import { MentionPickerPopover } from './MentionPickerPopover'
import { renderMentionHighlightOverlayText } from '../../lib/mention-highlight'

export default function ChatInputBar({
  input,
  isLoading,
  inputTokenEstimate,
  sessionTokenBase,
  lastTokenUsage,
  selectedModel,
  availableModels,
  activeSessionId,
  isScrolled = false,
  onInputChange,
  onSend,
  onCancel,
  setOpenDropdown,
  recommendedTier,
  taskType,
  attachments,
  onRemoveAttachment,
  onPreviewAttachment,
  onPasteImage,
  onAddFiles,
  attachmentError,
  projectPath,
  onOpenChangesPanel,
  onSelectBoundTerminal,
  onRequestTerminalDock
}: Props): React.JSX.Element {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { agents, activeAgent, setActiveAgent } = useAgents()
  const [announcement, setAnnouncement] = useState('')

  // Sync overlay scroll with textarea
  useEffect(() => {
    if (overlayRef.current && textareaRef.current) {
      overlayRef.current.scrollTop = textareaRef.current.scrollTop
    }
  }, [input])

  const { summary: gitSummary } = useGitChangesSummary(projectPath)

  const mentionPicker = useMentionPicker({
    textareaRef,
    value: input,
    onChange: onInputChange,
    projectPath
  })

  useEffect(() => {
    if (mentionPicker.isOpen) {
      window.scrollTo(0, 0)
    }
  }, [mentionPicker.isOpen])

  const queuedMessagesBySession = useChatSessionStore((s) => s.queuedMessagesBySession)
  const queuedMessage = activeSessionId ? queuedMessagesBySession[activeSessionId] : undefined
  const isQueueFull = queuedMessage !== undefined
  const isCancelMode = isLoading && !input.trim() && attachments.length === 0
  const canSend = !isQueueFull && (input.trim().length > 0 || attachments.length > 0)

  const handleAttachmentClick = () => {
    fileInputRef.current?.click()
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onAddFiles(Array.from(e.target.files))
      e.target.value = ''
    }
  }

  // Auto-grow textarea
  const adjustHeight = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = '0'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [])

  useEffect(() => {
    adjustHeight()
  }, [input, adjustHeight])

  // Focus textarea when activeSessionId changes (e.g. Cmd+T or session switch)
  useEffect(() => {
    let frameId: number | null = null
    if (activeSessionId) {
      frameId = requestAnimationFrame(() => {
        textareaRef.current?.focus()
      })
    }
    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [activeSessionId])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [menuDismissed, setMenuDismissed] = useState(false)

  // Filter commands based on input
  const filteredCommands = SLASH_COMMANDS.filter((cmd) =>
    cmd.name.toLowerCase().startsWith(input.toLowerCase())
  )

  const showSlashMenu =
    input.startsWith('/') &&
    !input.includes(' ') &&
    filteredCommands.length > 0 &&
    !menuDismissed &&
    !mentionPicker.isOpen

  // Reset menuDismissed when input changes back to empty
  useEffect(() => {
    if (!input) {
      setMenuDismissed(false)
    }
  }, [input])

  // Keep index in bound if commands list shrinks
  useEffect(() => {
    if (selectedIndex >= filteredCommands.length) {
      setSelectedIndex(0)
    }
  }, [filteredCommands, selectedIndex])

  const handleSelectCommand = (cmdName: string) => {
    onInputChange(cmdName)
    setMenuDismissed(false)
    setSelectedIndex(0)
    // Send command immediately after selection
    onSend(cmdName)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionPicker.handleKeyDown(e)) {
      return
    }

    if (showSlashMenu) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev + 1) % filteredCommands.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((prev) => (prev - 1 + filteredCommands.length) % filteredCommands.length)
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        handleSelectCommand(filteredCommands[selectedIndex].name)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenuDismissed(true)
        return
      }
    }

    if (e.key === 'Tab' && e.shiftKey) {
      const isMultiline = input.includes('\n')
      if (!isMultiline) {
        e.preventDefault()
        const list = [...agents, null]
        const currentIndex = activeAgent
          ? list.findIndex((a) => a?.id === activeAgent.id)
          : list.length - 1
        const nextIndex = (currentIndex + 1) % list.length
        const nextAgent = list[nextIndex]
        setActiveAgent(nextAgent)
        const agentName = nextAgent ? nextAgent.name : 'Broadcast all'
        setAnnouncement(`Switched agent to ${agentName}`)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!isQueueFull) {
        onSend(undefined, attachments)
      }
    }
  }

  const sendButtonLabel = isQueueFull
    ? 'Queue is full'
    : isCancelMode
      ? 'Cancel execution'
      : isLoading
        ? 'Queue message'
        : 'Send message'

  return (
    <div
      className={`shrink-0 px-4 py-3 border-t relative transition-shadow duration-200 ${
        isScrolled
          ? 'border-border/80 bg-panel/90 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]'
          : 'border-border bg-panel/40'
      }`}
    >
      {/* Slash command popover */}
      {showSlashMenu && (
        <div className="absolute bottom-[calc(100%-8px)] left-4 right-4 z-50 flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-xl border border-border/70 bg-popover/95 p-1.5 shadow-xl shadow-black/10 backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="mb-1 border-b border-border/40 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Slash commands
          </div>
          {filteredCommands.map((cmd, idx) => (
            <button
              key={cmd.name}
              type="button"
              onClick={() => handleSelectCommand(cmd.name)}
              className={`w-full cursor-pointer rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                idx === selectedIndex
                  ? 'bg-accent text-accent-foreground'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="font-mono font-semibold">{cmd.name}</div>
                <div
                  className={`truncate text-[10px] ${
                    idx === selectedIndex ? 'text-accent-foreground/75' : 'text-muted-foreground'
                  }`}
                >
                  {cmd.description}
                </div>
              </div>
            </button>
          ))}
          <div className="mt-1 flex items-center gap-3 border-t border-border/40 px-2.5 pb-0.5 pt-1.5 text-[9px] text-muted-foreground/70 select-none">
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-border/60 bg-muted/60 px-1 font-mono text-[8px]">
                ↑↓
              </kbd>
              navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-border/60 bg-muted/60 px-1 font-mono text-[8px]">
                ↵
              </kbd>
              select
            </span>
            <span className="flex items-center gap-1">
              <kbd className="rounded border border-border/60 bg-muted/60 px-1 font-mono text-[8px]">
                esc
              </kbd>
              dismiss
            </span>
          </div>
        </div>
      )}

      {/* Error message for attachments */}
      {attachmentError && (
        <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-1.5 text-xs text-destructive animate-in fade-in slide-in-from-top-1 duration-150">
          <svg
            className="h-3.5 w-3.5 shrink-0"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            />
          </svg>
          <span className="min-w-0 flex-1 truncate">{attachmentError}</span>
        </div>
      )}

      {/* Unified composer card: attachments, textarea, and toolbar in one surface.
          NOTE: no overflow-hidden here — dropdown panels (model/agent/terminal/playbook)
          open upward from the toolbar and must not be clipped. */}
      <div className="relative w-full rounded-2xl border border-border/60 bg-background shadow-sm transition-all duration-200 hover:border-border focus-within:border-accent/50 focus-within:ring-[3px] focus-within:ring-accent/10">
        {/* Image attachment preview strip — clipped wrapper keeps top corners round */}
        <div className="overflow-hidden rounded-t-2xl">
          <ImageAttachmentStrip
            attachments={attachments}
            onRemove={onRemoveAttachment}
            onPreview={onPreviewAttachment}
          />
        </div>

        {/* Textarea — auto-grow with custom overlay highlighting */}
        <div className="relative w-full">
          <MentionPickerPopover
            isOpen={mentionPicker.isOpen}
            items={mentionPicker.items}
            selectedIndex={mentionPicker.selectedIndex}
            isLoading={mentionPicker.isLoading}
            caretCoords={mentionPicker.caretCoords}
            onSelectItem={mentionPicker.selectItem}
            textareaRef={textareaRef}
          />
          {/* Visual highlight overlay — padding/typography must stay in sync with the textarea below */}
          <div
            ref={overlayRef}
            className="pointer-events-none absolute inset-0 box-border min-h-[72px] max-h-[200px] w-full overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words px-3.5 pb-2 pt-3 font-inherit text-[13px] leading-relaxed text-foreground"
            aria-hidden="true"
          >
            {renderMentionHighlightOverlayText(input)}
            {!input && (
              <span className="pointer-events-none select-none text-muted-foreground/60">
                {isQueueFull
                  ? 'Queue is full. Please wait for the current task to finish...'
                  : isLoading
                    ? 'Add next command to queue...'
                    : 'Give command to the agent...'}
              </span>
            )}
          </div>

          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={onPasteImage}
            onScroll={(e) => {
              if (overlayRef.current) {
                overlayRef.current.scrollTop = e.currentTarget.scrollTop
              }
            }}
            placeholder=""
            disabled={isQueueFull}
            rows={1}
            aria-keyshortcuts="Shift+Tab"
            style={{ color: 'transparent', caretColor: 'var(--foreground)' }}
            className="relative z-10 box-border min-h-[72px] max-h-[200px] w-full resize-none overflow-y-auto border-0 bg-transparent px-3.5 pb-2 pt-3 font-inherit text-[13px] leading-relaxed text-transparent outline-none"
          />
        </div>

        {/* Toolbar: attach + context pickers on the left; git status and send on the right */}
        <div className="flex min-w-0 items-center gap-1 px-2 pb-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              onClick={handleAttachmentClick}
              disabled={isLoading || isQueueFull}
              aria-label="Attach image"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-all duration-150 hover:bg-muted hover:text-foreground active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
              title="Attach image"
            >
              <Paperclip size={15} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="mx-1 h-4 w-px shrink-0 bg-border/60" aria-hidden="true" />

            <AgentDropdown compact onOpen={() => setOpenDropdown('agent')} />
            <ModelDropdown compact onOpen={() => setOpenDropdown('model')} />
            <TerminalBindingDropdown
              compact
              onOpen={() => setOpenDropdown('terminal')}
              onSelectTerminal={onSelectBoundTerminal}
              onRequestTerminalDock={onRequestTerminalDock}
            />
            <PlaybookDropdown compact onOpen={() => setOpenDropdown('playbook')} />
            <TokenUsageIndicator
              modelName={selectedModel}
              availableModels={availableModels}
              usage={lastTokenUsage}
              sessionBase={sessionTokenBase}
              inputTokens={inputTokenEstimate}
            />
            {recommendedTier && (
              <div className="hidden shrink-0 select-none items-center gap-1 rounded-full border border-accent/20 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent-foreground animate-in fade-in zoom-in-95 duration-200 sm:flex">
                <span>Suggest:</span>
                <span className="font-semibold capitalize">{recommendedTier}</span>
                {taskType && (
                  <span className="font-mono text-[9px] opacity-70">
                    ({taskType.replace('_', ' ')})
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {gitSummary && onOpenChangesPanel && (
              <GitChangesBadge summary={gitSummary} onClick={onOpenChangesPanel} />
            )}

            <button
              type="button"
              onClick={isCancelMode ? onCancel : () => onSend(undefined, attachments)}
              disabled={isQueueFull || (!isCancelMode && !canSend)}
              aria-label={sendButtonLabel}
              title={sendButtonLabel}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all duration-200 ${
                isQueueFull
                  ? 'cursor-not-allowed bg-muted text-muted-foreground/50'
                  : isCancelMode
                    ? 'cursor-pointer bg-destructive text-destructive-foreground shadow-sm hover:scale-105 hover:bg-destructive/90 active:scale-95'
                    : canSend
                      ? 'cursor-pointer bg-accent text-accent-foreground shadow-[0_2px_10px_-2px] shadow-accent/40 hover:scale-105 hover:bg-accent/90 active:scale-95'
                      : 'cursor-not-allowed bg-muted text-muted-foreground/50'
              }`}
            >
              {isCancelMode ? (
                <Square size={11} fill="currentColor" stroke="none" />
              ) : (
                <ArrowUp size={16} strokeWidth={2.5} />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Accessibility Announcement for Agent Switch */}
      <div
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0
        }}
        aria-live="polite"
      >
        {announcement}
      </div>
    </div>
  )
}
