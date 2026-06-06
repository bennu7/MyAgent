import { useSettingsStore } from '../../stores/settings-store'
import ProviderApiKeyForm from './ProviderApiKeyForm'

export default function MCPToolsSettings(): React.JSX.Element {
  const { providers, toggleMcpEnabled } = useSettingsStore()

  const mcpList = Object.values(providers).filter((p) => p.kind === 'search' || p.kind === 'mcp')

  return (
    <div className="p-6 overflow-y-auto flex-1 space-y-6 animate-in fade-in duration-150">
      <div>
        <h3 className="text-xs font-semibold text-foreground uppercase tracking-wider">
          MCP & Search Tools
        </h3>
        <p className="text-[11px] text-muted-foreground mt-0.5">
          Configure external tools and Model Context Protocol (MCP) integrations to extend the
          agent's capabilities.
        </p>
      </div>

      <div className="space-y-6">
        {mcpList.map((mcp) => {
          const isEnabled = mcp.enabled !== false

          return (
            <div
              key={mcp.id}
              className="p-5 rounded-xl border border-border bg-muted/10 space-y-4 transition-all"
            >
              {/* Header with toggle */}
              <div className="flex items-center justify-between">
                <div className="space-y-1 pr-4">
                  <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    {mcp.name}
                    <span
                      className={`inline-block w-2 h-2 rounded-full ${
                        isEnabled && mcp.apiKey
                          ? 'bg-green-500'
                          : isEnabled
                            ? 'bg-blue-400'
                            : 'bg-muted-foreground/30'
                      }`}
                    />
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    {mcp.description || 'External integration tool.'}
                  </p>
                </div>

                {/* Modern Switch Toggle */}
                <button
                  onClick={() => toggleMcpEnabled(mcp.id, !isEnabled)}
                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    isEnabled ? 'bg-accent' : 'bg-muted'
                  }`}
                  aria-label={`Toggle ${mcp.name}`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-background shadow ring-0 transition duration-200 ease-in-out ${
                      isEnabled ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* API Key settings — always visible so user knows if a key is saved */}
              <div
                className={`pt-4 border-t border-border/50 transition-opacity duration-200 ${!isEnabled ? 'opacity-50 pointer-events-none' : ''}`}
              >
                {!isEnabled && (
                  <p className="text-[10px] text-muted-foreground mb-3 italic">
                    Enable the tool above to edit or test the API key.
                  </p>
                )}
                <ProviderApiKeyForm
                  providerId={mcp.id}
                  providerName={mcp.name}
                  placeholder={
                    mcp.id === 'context7'
                      ? 'Enter Context7 API key (optional)...'
                      : `Enter ${mcp.name} API key...`
                  }
                  description={
                    mcp.id === 'exa' ? (
                      <>
                        <p className="text-foreground font-medium">
                          Primary backend for web research
                        </p>
                        <p>
                          `webResearch` will use Exa search and extracted page content first, then
                          fall back to public search when no Exa key is configured or Exa fails.
                        </p>
                      </>
                    ) : mcp.id === 'context7' ? (
                      <>
                        <p className="text-foreground font-medium">
                          Developer Documentation Context
                        </p>
                        <p>
                          Allows the agent to search official developer docs for frameworks,
                          libraries, and APIs dynamically to ensure accurate code generation.
                        </p>
                      </>
                    ) : null
                  }
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
