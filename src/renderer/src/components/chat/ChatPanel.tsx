import React, { useLayoutEffect, useState, useEffect, useCallback } from 'react'
import { useAgents, useSettings, useProjects } from '../../hooks/useStores'
import { useChatHistory } from '../../hooks/useChatHistory'
import ChatTopBar from './ChatTopBar'
import ChatMessageList from './ChatMessageList'
import ChatInputBar from './ChatInputBar'
import ScrollToBottomButton from './ScrollToBottomButton'
import { isNearBottom, scrollContainerToBottom } from '../../lib/chat-scroll'
import { useSessionTokens } from '../../hooks/chat/useSessionTokens'
import { useChatToolCalls } from '../../hooks/chat/useChatToolCalls'
import { useAgentExecution } from '../../hooks/chat/useAgentExecution'
import TerminalPane from '../terminal/TerminalPane'
import SelectTerminalModal from './SelectTerminalModal'
import ApprovalCard from './ApprovalCard'

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../ui/resizable'
import {
  TERMINAL_DEFAULT_PX,
  TERMINAL_MAX_PX,
  TERMINAL_MIN_PX
} from '../../lib/panel-layout-defaults'

import { useChatPanelResize } from '../../hooks/chat/useChatPanelResize'
import { useChatPanelIpc } from '../../hooks/chat/useChatPanelIpc'
import { useChatPanelState } from '../../hooks/chat/useChatPanelState'
import { useChatPanelActions } from '../../hooks/chat/useChatPanelActions'
import { useChatSearchStore } from '../../stores/chat-search-store'
import { ChatSearchBox } from './ChatSearchBox'

interface Props {
  onOpenSettings: () => void
  isSidebarCollapsed: boolean
  onExpandSidebar: () => void
}

export default function ChatPanel({
  onOpenSettings,
  isSidebarCollapsed,
  onExpandSidebar
}: Props): React.JSX.Element {
  const { activeAgent } = useAgents()
  const [activePermission, setActivePermission] = useState<{
    id: string
    agentId: string
    toolName: string
    toolCategory: 'read' | 'write' | 'terminal' | 'delete' | 'web' | 'mcp'
    toolArgs: Record<string, unknown>
    riskLevel: 'safe' | 'caution' | 'destructive'
    description: string
  } | null>(null)
  const [isScrolled, setIsScrolled] = useState(false)

  useEffect(() => {
    // Listen for agent tool execution permission requests
    const unsubRequest = window.api.agent.onPermissionRequested((data) => {
      setActivePermission(data)
    })
    // Auto-clear permission dialog if the agent stream ends or errors out
    const unsubEnd = window.api.agent.onStreamEnd(() => {
      setActivePermission(null)
    })

    return () => {
      unsubRequest()
      unsubEnd()
    }
  }, [])

  const handleResolvePermission = async (approved: boolean, alwaysAllow?: boolean) => {
    if (activePermission) {
      await window.api.agent.resolvePermission(activePermission.id, approved, alwaysAllow)
      setActivePermission(null)
    }
  }

  const { selectedModel, providers, markModelAsCongested, clearModelCongestion, availableModels } =
    useSettings()
  const { activeProject } = useProjects()
  const { loadHistory, clearHistory } = useChatHistory()

  const {
    sessions,
    activeSessionId,
    messages,
    setMessages,
    setOpenDropdown,
    lastTokenUsage,
    setLastTokenUsage,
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
    projectId: activeProject?.id
  })

  const { input, setInput, sessionTokenBase, inputTokenEstimate, refreshTokenBase } =
    useSessionTokens({
      sessionId: activeSessionId,
      selectedModel,
      messageCount: messages.length
    })

  const { isLoading, isCompressingContext, handleSend, handleCancel } = useAgentExecution({
    activeAgent,
    activeProject,
    activeSessionId,
    selectedModel,
    providers,
    setMessages,
    setLastTokenUsage,
    setLiveToolCalls,
    replacePersistedToolCalls,
    markModelAsCongested,
    clearModelCongestion,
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
    activeSessionId,
    activeProject,
    activeAgent,
    selectedModel,
    input,
    setInput,
    messages,
    setMessages,
    loadHistory,
    clearHistory,
    setLastTokenUsage,
    refreshTokenBase,
    handleSend,
    scrollContainerRef,
    forceScrollOnNextMessageRef,
    setHasUnreadNewMessages,
    setShowScrollButton,
    hasMore,
    setHasMore,
    isFetchingMore,
    setIsFetchingMore,
    syncScrollButtonVisibility,
    scrollRafRef
  })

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
      syncScrollButtonVisibility()
      return
    }

    if (!activeSearchKeyword) {
      const isNear = isNearBottom(el)
      const hasNewMessages = messages.length > prevMessageCountRef.current

      if (forceScrollOnNextMessageRef.current && hasNewMessages) {
        forceScrollOnNextMessageRef.current = false
        setHasUnreadNewMessages(false)
        scrollContainerToBottom(el, 'smooth')
      } else if (isNear) {
        if (hasNewMessages) {
          scrollContainerToBottom(el, 'smooth')
        } else if (isLoading) {
          scrollContainerToBottom(el, 'auto')
        }
      }
    }

    prevMessageCountRef.current = messages.length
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
  useLayoutEffect(() => {
    if (!activeSessionId || prevSessionIdRef.current !== activeSessionId) return
    schedulePinnedScroll('auto')
  }, [toolCallsMap, activeSessionId, schedulePinnedScroll, prevSessionIdRef])

  const handleScrollWithShadow = useCallback(() => {
    handleMessageListScroll()
    const el = scrollContainerRef.current
    if (el) {
      setIsScrolled(el.scrollTop > 10)
    }
  }, [handleMessageListScroll, scrollContainerRef])

  const hasApiKey = Object.values(providers).some((p: any) => p.apiKey)
  const activeSessionObj = sessions.find((s) => s.id === activeSessionId)
  const sessionName = activeSessionObj ? activeSessionObj.title : 'MyAgent Workspace'

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      <ChatTopBar
        sessionName={sessionName}
        modelName={selectedModel}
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
              <div className="relative flex flex-1 flex-col min-h-0">
                <ChatMessageList
                  messages={messages}
                  toolCallsMap={toolCallsMap}
                  isLoading={isLoading || isManualCompacting}
                  isCompressingContext={isCompressingContext || isManualCompacting}
                  hasApiKey={hasApiKey}
                  activeProjectId={activeProject?.id ?? null}
                  messagesEndRef={messagesEndRef}
                  scrollContainerRef={scrollContainerRef}
                  onScroll={handleScrollWithShadow}
                  onOpenSettings={onOpenSettings}
                  onEditMessage={handleEditMessage}
                  isFetchingMore={isFetchingMore}
                />
                <ScrollToBottomButton
                  visible={showScrollButton}
                  onClick={handleScrollToBottom}
                  hasUnread={hasUnreadNewMessages}
                />
                <ChatSearchBox messages={messages} scrollContainerRef={scrollContainerRef} />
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
                onSend={handleSendMessage}
                onCancel={() => handleCancel()}
                setOpenDropdown={setOpenDropdown}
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
            defaultSize={TERMINAL_DEFAULT_PX}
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
    </div>
  )
}
