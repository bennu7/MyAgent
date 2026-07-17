import AgentDropdown from '../dropdowns/AgentDropdown'
import ModelDropdown from '../dropdowns/ModelDropdown'
import TerminalBindingDropdown from '../dropdowns/TerminalBindingDropdown'
import PlaybookDropdown from '../dropdowns/PlaybookDropdown'
import TokenUsageIndicator from './TokenUsageIndicator'
import GitChangesBadge from './GitChangesBadge'
import { useAgents } from '../../hooks/useStores'
import type { ImageAttachment } from '../../types/chat'
import { ImageAttachmentStrip } from './ImageAttachmentStrip'
import { Paperclip } from 'lucide-react'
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

  return (
    <div
      className={`shrink-0 px-4 py-3 border-t relative transition-shadow duration-200 ${
        isScrolled
          ? 'border-border/80 bg-panel/90 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]'
          : 'border-border bg-panel/40'
      }`}
    >
      {/* Autocomplete Popover */}
      {showSlashMenu && (
        <div className="absolute bottom-[calc(100%-8px)] left-4 right-4 z-50 bg-popover border border-border rounded-lg shadow-lg p-1.5 max-h-48 overflow-y-auto flex flex-col gap-0.5 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <div className="text-[10px] text-muted-foreground px-2.5 py-1.5 uppercase tracking-wider font-semibold border-b border-border/40 mb-1">
            Slash Commands
          </div>
          {filteredCommands.map((cmd, idx) => (
            <button
              key={cmd.name}
              type="button"
              onClick={() => handleSelectCommand(cmd.name)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left rounded-md transition-all text-xs cursor-pointer ${
                idx === selectedIndex
                  ? 'bg-accent text-accent-foreground font-medium'
                  : 'hover:bg-muted text-foreground'
              }`}
            >
              {/* <span className="text-sm shrink-k0">{cmd.icon}</span> */}
              <div className="flex-1 min-w-0">
                <div className="font-semibold font-mono">{cmd.name}</div>
                <div
                  className={`text-[10px] truncate ${
                    idx === selectedIndex ? 'text-accent-foreground/80' : 'text-muted-foreground'
                  }`}
                >
                  {cmd.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Error message for attachments */}
      {attachmentError && (
        <div className="text-xs text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-1.5 mb-2 flex items-center gap-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
          <svg
            className="w-3.5 h-3.5 shrink-0"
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
          <span className="flex-1 min-w-0 truncate">{attachmentError}</span>
        </div>
      )}

      {/* Image attachment preview strip */}
      <ImageAttachmentStrip
        attachments={attachments}
        onRemove={onRemoveAttachment}
        onPreview={onPreviewAttachment}
      />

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
        <div className="relative w-full rounded-lg border border-border/50 bg-background focus-within:border-muted-foreground transition-colors overflow-hidden">
          {/* Visual highlight overlay */}
          <div
            ref={overlayRef}
            className="absolute inset-0 pointer-events-none w-full p-2.5 text-foreground text-[13px] font-inherit leading-relaxed box-border whitespace-pre-wrap break-words overflow-y-auto overflow-x-hidden min-h-[80px] max-h-[200px]"
            aria-hidden="true"
          >
            {renderMentionHighlightOverlayText(input)}
            {!input && (
              <span className="text-muted-foreground/60 select-none pointer-events-none">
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
            className="w-full bg-transparent border-0 p-2.5 text-transparent text-[13px] resize-none outline-none font-inherit leading-relaxed box-border min-h-[80px] max-h-[200px] overflow-y-auto relative z-10"
          />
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

      {/* Toolbar: mode, model, usage on the left; git status and send on the right */}
      <div className="flex items-center gap-2 mt-2 relative min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleAttachmentClick}
            disabled={isLoading || isQueueFull}
            className="flex items-center justify-center w-7 h-7 rounded-md border border-border/50 bg-background hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            title="Lampirkan Gambar"
          >
            <Paperclip size={14} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handleFileChange}
          />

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
            <div className="hidden sm:flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-accent/10 border border-accent/20 text-accent-foreground select-none animate-in fade-in zoom-in-95 duration-200 shrink-0">
              <span>Suggest:</span>
              <span className="capitalize font-semibold">{recommendedTier}</span>
              {taskType && (
                <span className="text-[9px] opacity-70 font-mono">
                  ({taskType.replace('_', ' ')})
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {gitSummary && onOpenChangesPanel && (
            <GitChangesBadge summary={gitSummary} onClick={onOpenChangesPanel} />
          )}

          <button
            onClick={isCancelMode ? onCancel : () => onSend(undefined, attachments)}
            disabled={
              isQueueFull ? true : isCancelMode ? false : !input.trim() && attachments.length === 0
            }
            className={`flex items-center justify-center w-7 h-7 rounded-md border border-border/50 shrink-0 transition-colors ${
              isQueueFull
                ? 'bg-muted text-muted-foreground cursor-not-allowed'
                : isCancelMode
                  ? 'bg-destructive text-white cursor-pointer hover:bg-destructive/90'
                  : input.trim() || attachments.length > 0
                    ? 'bg-accent text-accent-foreground cursor-pointer hover:bg-accent/90'
                    : 'bg-muted text-muted-foreground cursor-not-allowed'
            }`}
            title={
              isQueueFull
                ? 'Queue is full'
                : isCancelMode
                  ? 'Cancel execution'
                  : isLoading
                    ? 'Queue message'
                    : 'Send message'
            }
          >
            {isCancelMode ? (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
              </svg>
            ) : (
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
