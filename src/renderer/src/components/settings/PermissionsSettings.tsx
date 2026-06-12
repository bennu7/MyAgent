import { useState, useEffect } from 'react'
import { ShieldAlert, ShieldCheck, Shield } from 'lucide-react'

interface AgentData {
  id: string
  name: string
  role: string
  safety_mode: 'safe' | 'approval' | 'autonomous'
  permissions: string
}

export default function PermissionsSettings(): React.JSX.Element {
  const [agents, setAgents] = useState<AgentData[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [saveStatus, setSaveStatus] = useState<string | null>(null)

  useEffect(() => {
    loadAgents()
  }, [])

  const loadAgents = async () => {
    setIsLoading(true)
    try {
      const data = await window.api.agent.getAgents()
      setAgents(data as AgentData[])
    } catch (e) {
      console.error('Failed to load agents settings:', e)
    } finally {
      setIsLoading(false)
    }
  }

  const handleModeChange = async (
    agentId: string,
    safetyMode: 'safe' | 'approval' | 'autonomous'
  ) => {
    try {
      setAgents((prev) =>
        prev.map((a) => (a.id === agentId ? { ...a, safety_mode: safetyMode } : a))
      )
      await window.api.agent.updateSafetyMode(agentId, safetyMode)
      setSaveStatus('Settings updated')
      setTimeout(() => setSaveStatus(null), 2000)
    } catch (e) {
      console.error('Failed to update agent safety mode:', e)
    }
  }

  if (isLoading) {
    return (
      <div className="p-6 flex-1 flex items-center justify-center text-xs text-muted-foreground">
        Loading agent configuration...
      </div>
    )
  }

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-6 animate-in fade-in duration-150">
      <div className="flex justify-between items-start">
        <div>
          <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
            Agent Permissions & Safety
          </h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Configure safety levels and prompt requirements for each built-in agent.
          </p>
        </div>
        {saveStatus && (
          <span className="text-[10px] text-emerald-500 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded font-medium">
            {saveStatus}
          </span>
        )}
      </div>

      <div className="border border-border rounded-xl divide-y divide-border overflow-hidden bg-panel/30">
        {agents.map((agent) => {
          const roleLabel = agent.role.charAt(0).toUpperCase() + agent.role.slice(1)

          return (
            <div key={agent.id} className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center size-8 rounded-lg bg-muted border border-border/60 shrink-0">
                  {agent.safety_mode === 'safe' ? (
                    <ShieldCheck className="size-4 text-emerald-500" />
                  ) : agent.safety_mode === 'autonomous' ? (
                    <ShieldAlert className="size-4 text-red-500" />
                  ) : (
                    <Shield className="size-4 text-amber-500" />
                  )}
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-foreground">{agent.name}</h4>
                  <p className="text-[10px] text-muted-foreground mt-0.5">Role: {roleLabel}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[10px] font-medium text-muted-foreground">
                  Safety Level:
                </label>
                <select
                  value={agent.safety_mode}
                  onChange={(e) =>
                    handleModeChange(agent.id, e.target.value as 'safe' | 'approval' | 'autonomous')
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-foreground focus:outline-none focus:border-accent transition-colors cursor-pointer"
                >
                  <option value="safe">Safe (No Terminal, Blocked)</option>
                  <option value="approval">Approval (Always Ask)</option>
                  <option value="autonomous">Autonomous (Never Ask)</option>
                </select>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
