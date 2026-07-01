import React, { useLayoutEffect, useState, useCallback } from 'react'
import { useSettings } from '../../hooks/useStores'
import { useChatHistory } from '../../hooks/useChatHistory'
import { useProjectStore } from '../../stores/project-store'
import { useSettingsStore } from '../../stores/settings-store'
import ChatTopBar from './ChatTopBar'
import ChatMessageList from './ChatMessageList'
import ChatInputBar from './ChatInputBar'
import ScrollToBottomButton from './ScrollToBottomButton'
import { CheckpointBanner, CheckpointChips, RateLimitBanner } from '../../../components/checkpoint'
import { isNearBottom, scrollContainerToBottom } from '../../lib/chat-scroll'
import { useSessionTokens } from '../../hooks/chat/useSessionTokens'
import { useChatToolCalls } from '../../hooks/chat/useChatToolCalls'
import { useAgentExecution } from '../../hooks/chat/useAgentExecution'
import TerminalPane from '../terminal/TerminalPane'
import SelectTerminalModal from './SelectTerminalModal'
import ApprovalCard from './ApprovalCard'

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../ui/resizable'
import { TERMINAL_MAX_PX, TERMINAL_MIN_PX } from '../../lib/panel-layout-defaults'

import { useChatPanelResize } from '../../hooks/chat/useChatPanelResize'
import { useChatPanelIpc } from '../../hooks/chat/useChatPanelIpc'
import { useChatPanelState } from '../../hooks/chat/useChatPanelState'
import { useChatPanelActions } from '../../hooks/chat/useChatPanelActions'
import { usePermissionDialog } from '../../hooks/chat/usePermissionDialog'
import { useStickyUserMessage } from '../../hooks/chat/useStickyUserMessage'
import { useChatSearchStore } from '../../stores/chat-search-store'
import StickyUserMessage from './StickyUserMessage'
import { ChatSearchBox } from './ChatSearchBox'
import { useImageAttachments } from '../../hooks/chat/useImageAttachments'
import { ImagePreviewDialog } from './ImagePreviewDialog'

interface Props {
  onOpenSettings: () => void
  isSettingsOpen?: boolean
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

export default function ChatPanel({
  onOpenSettings,
  isSettingsOpen = false,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const [isScrolled, setIsScrolled] = useState(false)
  const isNearBottomRef = React.useRef(true)
  const prevIsLoadingRef = React.useRef(false)
  const isSettingsOpenRef = React.useRef(isSettingsOpen)
  const lastScrollTopRef = React.useRef<number>(0)

  React.useEffect(() => {
    isSettingsOpenRef.current = isSettingsOpen
  }, [isSettingsOpen])

  const { activePermission, handleResolvePermission } = usePermissionDialog()

  const {
    attachments,
    isDragging,
    error: attachmentError,
    addFiles,
    removeAttachment,
    clearAll: clearAttachments,
    dragHandlers,
    pasteHandler
  } = useImageAttachments()

  const [previewAttachment, setPreviewAttachment] = useState<any | null>(null)

  const { providers, availableModels } = useSettings()
  const activeProject = useProjectStore((s) => s.activeProject)
  const selectedModel = useSettingsStore((s) => s.selectedModel)
  const { loadHistory, searchHistory, clearHistory } = useChatHistory()

  const {
    sessions,
    activeSessionId,
    messages,
    setOpenDropdown,
    lastTokenUsage,
    messagesEndRef,
    scrollContainerRef,
    prevMessageCountRef,
    forceScrollOnNextMessageRef,
    prevSessionIdRef,
    scrollRafRef,
    showScrollButton,
    setShowScrollButton,
    hasMore,
    setHasMore,
    isFetchingMore,
    setIsFetchingMore,
    hasUnreadNewMessages,
    setHasUnreadNewMessages,
    syncScrollButtonVisibility
  } = useChatPanelState({
    loadHistory
  })

  // 2. Resize Hook
  const {
    showRightTerminal,
    embeddedSessionId,
    showSelectModal,
    setShowSelectModal,
    activeSessionsForSelect,
    terminalPanelRef,
    handleToggleTerminal,
    openSelectionFromSidebar,
    handleSelectSession,
    handleCreateNewSessionFromModal,
    handleCloseSidebar
  } = useChatPanelResize({
    activeProject
  })

  // 3. IPC & Shortcuts Hook
  useChatPanelIpc({
    handleToggleTerminal
  })

  // Other hooks used by ChatPanel
  const { toolCallsMap, setLiveToolCalls, replacePersistedToolCalls } = useChatToolCalls({
    messages,
    projectId: activeProject?.id,
    sessionId: activeSessionId
  })

  const {
    input,
    setInput,
    sessionTokenBase,
    inputTokenEstimate,
    refreshTokenBase,
    recommendedTier,
    taskType
  } = useSessionTokens({
    sessionId: activeSessionId,
    selectedModel,
    messageCount: messages.length
  })

  const { isLoading, isCompressingContext, handleSend, handleCancel } = useAgentExecution({
    setLiveToolCalls,
    replacePersistedToolCalls,
    onOpenSettings,
    refreshTokenBase
  })

  // 4. Actions Hook
  const {
    isManualCompacting,
    handleScrollToBottom,
    schedulePinnedScroll,
    handleClearHistory,
    handleEditMessage,
    handleSendMessage,
    handleMessageListScroll
  } = useChatPanelActions({
    refs: {
      scrollContainerRef,
      messagesEndRef,
      forceScrollOnNextMessageRef,
      scrollRafRef,
      isNearBottomRef
    },
    input,
    setInput,
    loadHistory,
    clearHistory,
    refreshTokenBase,
    handleSend,
    scrollUI: {
      setHasUnreadNewMessages,
      setShowScrollButton,
      hasMore,
      setHasMore,
      isFetchingMore,
      setIsFetchingMore,
      syncScrollButtonVisibility
    }
  })

  // Clear attachments and attachment errors when switching sessions
  React.useEffect(() => {
    clearAttachments()
  }, [activeSessionId, clearAttachments])

  // Preserve scroll position when settings modal opens/closes
  useLayoutEffect(() => {
    const el = scrollContainerRef.current
    if (!el) return

    if (!isSettingsOpen) {
      const savedScroll = lastScrollTopRef.current
      if (savedScroll > 0) {
        // Immediate restore to prevent visual flicker
        el.scrollTop = savedScroll

        // Delayed fallback restore to handle async layout/focus shifts
        const timer = setTimeout(() => {
          if (scrollContainerRef.current) {
            scrollContainerRef.current.scrollTop = savedScroll
          }
        }, 0)

        return () => clearTimeout(timer)
      }
    }
    return undefined
  }, [isSettingsOpen, scrollContainerRef])

  // Consolidated Scroll Management Effect
  useLayoutEffect(() => {
    if (!activeSessionId) return

    const el = scrollContainerRef.current
    if (!el) return

    const isSessionSwitch = prevSessionIdRef.current !== activeSessionId
    const activeSearchKeyword = useChatSearchStore.getState().searchKeyword

    if (isSessionSwitch) {
      if (!activeSearchKeyword) {
        scrollContainerToBottom(el, 'auto')
      }

      if (messages.length > 0 || (!isLoading && !isFetchingMore)) {
        prevSessionIdRef.current = activeSessionId
        prevMessageCountRef.current = messages.length
      }
      isNearBottomRef.current = true
      prevIsLoadingRef.current = isLoading
      syncScrollButtonVisibility()
      return
    }

    if (!activeSearchKeyword) {
      const wasNear = isNearBottomRef.current
      const hasNewMessages = messages.length > prevMessageCountRef.current
      const justFinished = prevIsLoadingRef.current && !isLoading

      if (forceScrollOnNextMessageRef.current && hasNewMessages) {
        forceScrollOnNextMessageRef.current = false
        setHasUnreadNewMessages(false)
        scrollContainerToBottom(el, 'smooth')
        isNearBottomRef.current = true
      } else if (wasNear) {
        if (hasNewMessages) {
          scrollContainerToBottom(el, 'smooth')
          isNearBottomRef.current = true
        } else if (isLoading) {
          scrollContainerToBottom(el, 'auto')
          isNearBottomRef.current = true
        } else if (justFinished) {
          // AI just finished responding — do a final scroll to bottom if the user was following the stream
          scrollContainerToBottom(el, 'auto')
          isNearBottomRef.current = true
        }
      }
    }

    prevMessageCountRef.current = messages.length
    prevIsLoadingRef.current = isLoading
    syncScrollButtonVisibility()
  }, [
    messages,
    isLoading,
    isFetchingMore,
    activeSessionId,
    syncScrollButtonVisibility,
    scrollContainerRef,
    prevSessionIdRef,
    prevMessageCountRef,
    forceScrollOnNextMessageRef,
    setHasUnreadNewMessages
  ])

  // Follow tool-call accordion growth while pinned to bottom
  const lastAssistantMessageId = React.useMemo(() => {
    const lastMsg = [...messages].reverse().find((m) => m.role === 'assistant')
    return lastMsg?.id || null
  }, [messages])

  const activeToolCalls = toolCallsMap[lastAssistantMessageId || '']

  useLayoutEffect(() => {
    if (!activeSessionId || prevSessionIdRef.current !== activeSessionId || !isLoading) return
    schedulePinnedScroll('auto')
  }, [activeToolCalls, activeSessionId, schedulePinnedScroll, prevSessionIdRef, isLoading])

  const handleScrollWithShadow = useCallback(() => {
    handleMessageListScroll()
    const el = scrollContainerRef.current
    if (el) {
      setIsScrolled(el.scrollTop > 10)
      isNearBottomRef.current = isNearBottom(el, 80)
      if (!isSettingsOpenRef.current) {
        lastScrollTopRef.current = el.scrollTop
      }
    }
  }, [handleMessageListScroll, scrollContainerRef])

  const isSettingsLoaded = useSettingsStore((s) => s.isLoaded)
  const hasApiKey = !isSettingsLoaded || Object.values(providers).some((p: any) => p.apiKey)
  const activeSessionObj = sessions.find((s) => s.id === activeSessionId)

  const { userMessage: stickyUserMessage, scrollToMessage: scrollToStickyMessage } =
    useStickyUserMessage(messages, scrollContainerRef, activeSessionId)
  const sessionName = activeSessionObj ? activeSessionObj.title : 'MyAgent Workspace'

  // Resolve model display name if available
  const parseModelComposite = (compositeId: string) => {
    if (compositeId.includes(':')) {
      const parts = compositeId.split(':')
      const providerId = parts[0]
      const modelName = parts.slice(1).join(':')
      return { providerId, modelName }
    }
    return { providerId: undefined, modelName: compositeId }
  }

  const { providerId: selProviderId, modelName: selModelName } = parseModelComposite(selectedModel)
  const activeModelObj = availableModels.find((m) => {
    if (selProviderId && (m as any).provider) {
      return (m as any).provider === selProviderId && m.name === selModelName
    }
    return m.name === selModelName
  })
  const modelDisplayName = activeModelObj?.displayName || selModelName

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      <ChatTopBar
        sessionName={sessionName}
        modelName={modelDisplayName}
        projectPath={activeProject?.path}
        onClearHistory={handleClearHistory}
        showTerminal={showRightTerminal}
        onToggleTerminal={handleToggleTerminal}
        isSidebarCollapsed={isSidebarCollapsed}
        onExpandSidebar={onExpandSidebar}
      />

      <div className="flex-1 flex min-h-0 w-full overflow-hidden">
        <ResizablePanelGroup orientation="horizontal">
          {/* Chat Messages & Input Panel */}
          <ResizablePanel id="chat-area-panel" animated defaultSize="75%" minSize="40%">
            <div className="grow flex flex-col h-full min-w-0">
              <div className="relative flex flex-1 flex-col min-h-0" {...dragHandlers}>
                {/* Visual drag and drop overlay */}
                {isDragging && (
                  <div className="absolute inset-0 bg-accent/15 border-2 border-dashed border-accent/40 z-50 flex flex-col items-center justify-center pointer-events-none backdrop-blur-[2px] animate-in fade-in duration-150 rounded-lg m-2">
                    <div className="bg-background/95 border border-border p-6 rounded-xl shadow-xl flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-full bg-accent/10 text-accent flex items-center justify-center">
                        <svg
                          className="w-6 h-6 animate-bounce"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2.5}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z"
                          />
                        </svg>
                      </div>
                      <div className="text-center">
                        <p className="text-sm font-semibold text-foreground">Drop images here</p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          Supports PNG, JPG, WEBP, GIF (Max 20MB)
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <RateLimitBanner
                  conversationId={activeSessionId || ''}
                  isLoading={isLoading}
                  onContinue={(checkpointId) => {
                    console.log('Continue from rate limit:', checkpointId)
                    handleSendMessage('lanjutin')
                  }}
                  onDiscard={async (checkpointId) => {
                    await window.electron.ipcRenderer.invoke(
                      'agent:checkpoint:discard',
                      checkpointId
                    )
                  }}
                />

                <CheckpointBanner
                  conversationId={activeSessionId || ''}
                  messageId={messages.filter((m) => m.role === 'assistant').at(-1)?.id}
                  isLoading={isLoading}
                  onContinue={(checkpointId) => {
                    console.log('Continue from checkpoint:', checkpointId)
                    handleSendMessage('lanjutin')
                  }}
                  onDiscard={async (checkpointId) => {
                    await window.electron.ipcRenderer.invoke(
                      'agent:checkpoint:discard',
                      checkpointId
                    )
                  }}
                />
                <CheckpointChips
                  conversationId={activeSessionId || ''}
                  onChipClick={(message) => {
                    handleSendMessage(message)
                  }}
                />

                <ChatMessageList
                  messages={messages}
                  toolCallsMap={toolCallsMap}
                  isLoading={isLoading || isManualCompacting}
                  isStreaming={isLoading}
                  isCompressingContext={isCompressingContext || isManualCompacting}
                  hasApiKey={hasApiKey}
                  isSettingsLoaded={isSettingsLoaded}
                  activeProjectId={activeProject?.id ?? null}
                  messagesEndRef={messagesEndRef}
                  scrollContainerRef={scrollContainerRef}
                  onScroll={handleScrollWithShadow}
                  onOpenSettings={onOpenSettings}
                  onEditMessage={handleEditMessage}
                  isFetchingMore={isFetchingMore}
                  projectPath={activeProject?.path}
                />
                <StickyUserMessage
                  userMessage={stickyUserMessage}
                  onClick={scrollToStickyMessage}
                />
                <ScrollToBottomButton
                  visible={showScrollButton}
                  onClick={() => {
                    isNearBottomRef.current = true
                    handleScrollToBottom(isLoading ? 'auto' : 'smooth')
                  }}
                  hasUnread={hasUnreadNewMessages}
                />
                <ChatSearchBox
                  activeSessionId={activeSessionId}
                  scrollContainerRef={scrollContainerRef}
                  searchHistory={searchHistory}
                />
              </div>

              {activePermission && (
                <ApprovalCard data={activePermission} onResolve={handleResolvePermission} />
              )}

              <ChatInputBar
                input={input}
                isLoading={isLoading || isManualCompacting}
                inputTokenEstimate={inputTokenEstimate}
                sessionTokenBase={sessionTokenBase}
                lastTokenUsage={lastTokenUsage}
                selectedModel={selectedModel}
                availableModels={availableModels}
                activeSessionId={activeSessionId}
                isScrolled={isScrolled}
                onInputChange={setInput}
                onSend={(overrideVal, atts) => {
                  handleSendMessage(overrideVal, atts)
                  clearAttachments()
                }}
                onCancel={() => handleCancel()}
                setOpenDropdown={setOpenDropdown}
                recommendedTier={recommendedTier}
                taskType={taskType}
                attachments={attachments}
                onRemoveAttachment={removeAttachment}
                onPreviewAttachment={setPreviewAttachment}
                onPasteImage={pasteHandler}
                onAddFiles={addFiles}
                attachmentError={attachmentError}
                projectPath={activeProject?.path}
              />
            </div>
          </ResizablePanel>

          <ResizableHandle disabled={!showRightTerminal} />

          <ResizablePanel
            id="terminal-area-panel"
            ref={terminalPanelRef}
            animated
            collapsible
            collapsedSize={0}
            defaultSize={0}
            minSize={TERMINAL_MIN_PX}
            maxSize={TERMINAL_MAX_PX}
            onResize={(size) => {
              if (size.inPixels > 0 && !terminalPanelRef.current?.isCollapsed()) {
                ;(terminalPanelRef as any).current.lastTerminalWidth = size.inPixels
              }
            }}
          >
            {showRightTerminal && embeddedSessionId && (
              <div className="w-full h-full border-l border-border flex flex-col bg-background overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-panel shrink-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
                    <span className="text-xs font-semibold font-mono truncate text-foreground">
                      {activeSessionsForSelect.find((s) => s.id === embeddedSessionId)?.title ||
                        'Terminal'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={openSelectionFromSidebar}
                      className="px-2 py-1 text-[10px] border border-border rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Switch Session
                    </button>
                    <button
                      onClick={handleCloseSidebar}
                      className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer text-xs"
                      title="Close Panel"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <TerminalPane sessionId={embeddedSessionId} />
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      {showSelectModal && (
        <SelectTerminalModal
          isOpen={showSelectModal}
          sessions={activeSessionsForSelect}
          onSelect={handleSelectSession}
          onCreateNew={handleCreateNewSessionFromModal}
          onClose={() => setShowSelectModal(false)}
        />
      )}

      {previewAttachment && (
        <ImagePreviewDialog
          isOpen={!!previewAttachment}
          onClose={() => setPreviewAttachment(null)}
          src={previewAttachment.dataUrl}
          alt={previewAttachment.name}
        />
      )}
    </div>
  )
}
