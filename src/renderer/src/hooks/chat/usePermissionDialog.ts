import { useState, useEffect, useCallback } from 'react'

interface PermissionData {
  id: string
  agentId: string
  toolName: string
  toolCategory: 'read' | 'write' | 'terminal' | 'delete' | 'web' | 'mcp'
  toolArgs: Record<string, unknown>
  riskLevel: 'safe' | 'caution' | 'destructive'
  description: string
}

/**
 * Manages the tool-execution permission dialog lifecycle.
 *
 * Subscribes to IPC events for permission requests and auto-clears the dialog
 * when the agent stream ends or errors out. Returns the active permission data
 * and a resolver to approve or deny the request.
 */
export function usePermissionDialog() {
  const [activePermission, setActivePermission] = useState<PermissionData | null>(null)

  useEffect(() => {
    const unsubRequest = window.api.agent.onPermissionRequested((data) => {
      setActivePermission(data)
    })
    const unsubEnd = window.api.agent.onStreamEnd(() => {
      setActivePermission(null)
    })

    return () => {
      unsubRequest()
      unsubEnd()
    }
  }, [])

  const handleResolvePermission = useCallback(
    async (approved: boolean, alwaysAllow?: boolean) => {
      if (activePermission) {
        await window.api.agent.resolvePermission(activePermission.id, approved, alwaysAllow)
        setActivePermission(null)
      }
    },
    [activePermission]
  )

  return {
    activePermission,
    handleResolvePermission
  }
}
