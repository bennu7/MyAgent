import { useState } from 'react'
import { Tabs, TabsList, TabsTrigger } from '../ui/tabs'
import ProviderApiKeyForm from './ProviderApiKeyForm'
import CustomModelsSection from './CustomModelsSection'
import CustomProvidersSection from './CustomProvidersSection'
import { useSettings } from '../../hooks/useStores'

const AI_PROVIDERS = [
  { id: 'opencode', name: 'OpenCode' },
  { id: 'openrouter', name: 'OpenRouter' },
  { id: 'agentrouter', name: 'AgentRouter' },
  // { id: 'gemini', name: 'Google Gemini' },
  // { id: 'openai', name: 'OpenAI' },
  // { id: 'manual-models', name: 'Manual Models' },
  { id: 'custom-providers', name: 'Custom Providers' }
]

export default function AIProvidersSettings(): React.JSX.Element {
  const { providers } = useSettings()
  const [activeTab, setActiveTab] = useState('opencode')

  const getTabDotClass = (providerId: string): string => {
    if (providerId === 'manual-models' || providerId === 'custom-providers') return 'bg-transparent'
    const isConfigured = !!providers[providerId]?.apiKey
    return isConfigured ? 'bg-green-500' : 'bg-muted-foreground/30'
  }

  return (
    <Tabs
      value={activeTab}
      onValueChange={setActiveTab}
      className="flex-grow flex flex-col min-w-0 min-h-0"
    >
      {/* Tab List */}
      <TabsList className="flex border-b border-border bg-background/50 overflow-x-auto shrink-0 scrollbar-none w-full justify-start rounded-none h-auto p-0 bg-transparent">
        {AI_PROVIDERS.map((provider) => (
          <TabsTrigger
            key={provider.id}
            value={provider.id}
            className="flex-1 min-w-[80px] px-3 py-3 text-[11px] font-medium transition-colors border-b-2 whitespace-nowrap rounded-none border-transparent data-[state=active]:border-accent data-[state=active]:text-accent data-[state=active]:bg-transparent hover:text-foreground text-muted-foreground bg-transparent shadow-none"
          >
            {provider.id !== 'manual-models' && provider.id !== 'custom-providers' && (
              <span
                className={getTabDotClass(provider.id)}
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  display: 'inline-block',
                  marginRight: 4,
                  flexShrink: 0
                }}
              />
            )}
            <span>{provider.name}</span>
          </TabsTrigger>
        ))}
      </TabsList>

      {/* Content */}
      <div className="p-6 overflow-y-auto flex-1 space-y-5 animate-in fade-in slide-in-from-right-2 duration-150">
        {activeTab === 'manual-models' ? (
          <CustomModelsSection provider="custom" />
        ) : activeTab === 'custom-providers' ? (
          <CustomProvidersSection />
        ) : (
          <div className="space-y-6">
            <ProviderApiKeyForm
              providerId={activeTab}
              providerName={AI_PROVIDERS.find((p) => p.id === activeTab)?.name || ''}
            />

            {/* If opencode or openrouter, also show their manual custom models sections below */}
            {activeTab === 'opencode' && !!providers.opencode?.apiKey && (
              <div className="pt-4 border-t border-border">
                <CustomModelsSection provider="opencode" />
              </div>
            )}

            {activeTab === 'openrouter' && !!providers.openrouter?.apiKey && (
              <div className="pt-4 border-t border-border">
                <CustomModelsSection provider="openrouter" />
              </div>
            )}
          </div>
        )}
      </div>
    </Tabs>
  )
}
