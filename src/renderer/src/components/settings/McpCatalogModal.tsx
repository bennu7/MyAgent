import { useCallback, useEffect, useState } from 'react'
import {
  useMcpStore,
  type McpRecipeCatalogEntry,
  type McpSetupFromRecipeResult
} from '../../stores/mcp-store'
import {
  X,
  Loader2,
  Globe,
  Server,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Sparkles
} from 'lucide-react'

interface Props {
  onClose: () => void
  onSuccess?: (serverId: string) => void
}

type Step = 'catalog' | 'setup' | 'result'

export default function McpCatalogModal({ onClose, onSuccess }: Props): React.JSX.Element {
  const { listRecipes, setupFromRecipe } = useMcpStore()
  const [step, setStep] = useState<Step>('catalog')
  const [recipes, setRecipes] = useState<McpRecipeCatalogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<McpRecipeCatalogEntry | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [force, setForce] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [result, setResult] = useState<McpSetupFromRecipeResult | null>(null)

  const fetchRecipes = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    const response = await listRecipes()
    if (!response.success) {
      setLoadError(response.error ?? 'Failed to load catalog')
      setRecipes([])
    } else {
      setRecipes(response.recipes)
    }
    setLoading(false)
  }, [listRecipes])

  useEffect(() => {
    void fetchRecipes()
  }, [fetchRecipes])

  const openSetup = (recipe: McpRecipeCatalogEntry) => {
    setSelected(recipe)
    setApiKey('')
    setShowKey(false)
    setForce(recipe.alreadyInstalled)
    setSubmitError(null)
    setStep('setup')
  }

  const handleSetup = async () => {
    if (!selected) return
    if (!apiKey.trim()) {
      setSubmitError('API key is required')
      return
    }

    setSubmitting(true)
    setSubmitError(null)
    const setupResult = await setupFromRecipe({
      recipeId: selected.id,
      apiKey: apiKey.trim(),
      force
    })
    setSubmitting(false)
    setResult(setupResult)
    setStep('result')

    if (setupResult.success) {
      onSuccess?.(setupResult.serverId)
    }
  }

  const handleDone = () => {
    if (result?.success) {
      onClose()
      return
    }
    setStep('setup')
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-background/60 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-xl mx-4 rounded-2xl bg-panel border border-border shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2 min-w-0">
            {step === 'setup' && (
              <button
                type="button"
                onClick={() => setStep('catalog')}
                className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer shrink-0"
                aria-label="Back to catalog"
              >
                <ArrowLeft className="size-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground truncate">
                {step === 'catalog' && 'Add from catalog'}
                {step === 'setup' && selected?.name}
                {step === 'result' && (result?.success ? 'Setup complete' : 'Setup failed')}
              </h2>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
                {step === 'catalog' &&
                  'Choose a known MCP provider — URL and transport are configured automatically.'}
                {step === 'setup' &&
                  'Enter your API key. It is stored encrypted, never in chat history.'}
                {step === 'result' && selected?.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-7 items-center justify-center rounded-lg text-muted-foreground/70 hover:text-foreground hover:bg-foreground/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 max-h-[65vh] overflow-y-auto">
          {step === 'catalog' && (
            <>
              {loading ? (
                <div className="flex items-center justify-center py-12 text-muted-foreground">
                  <Loader2 className="size-5 animate-spin" />
                  <span className="ml-2 text-xs">Loading catalog...</span>
                </div>
              ) : loadError ? (
                <div className="text-center py-10 space-y-3">
                  <XCircle className="size-8 mx-auto text-destructive/80" />
                  <p className="text-xs text-muted-foreground">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void fetchRecipes()}
                    className="text-xs text-accent hover:underline cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              ) : recipes.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-10">
                  No recipes available.
                </p>
              ) : (
                <div className="space-y-3">
                  {recipes.map((recipe) => (
                    <RecipeCard key={recipe.id} recipe={recipe} onSetup={() => openSetup(recipe)} />
                  ))}
                </div>
              )}
            </>
          )}

          {step === 'setup' && selected && (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground leading-relaxed">
                {selected.description}
              </p>

              <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                  Included tools
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {selected.preferredTools.map((tool) => (
                    <span
                      key={tool}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-accent/15 text-accent-foreground font-mono"
                    >
                      {tool}
                    </span>
                  ))}
                </div>
                {selected.disabledToolsByDefault.length > 0 && (
                  <p className="text-[10px] text-muted-foreground">
                    Async tools disabled by default: {selected.disabledToolsByDefault.join(', ')}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-medium text-muted-foreground mb-1">
                  API Key
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={selected.id === 'firecrawl' ? 'fc-...' : 'Enter API key'}
                    className="w-full px-3 py-2 pr-10 rounded-lg bg-muted border border-border text-foreground text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus:border-accent transition-colors font-mono"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                  >
                    {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
              </div>

              {selected.alreadyInstalled && (
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={force}
                    onChange={(e) => setForce(e.target.checked)}
                    className="mt-0.5 rounded border-border"
                  />
                  <span className="text-[11px] text-muted-foreground">
                    Re-apply recipe configuration (fixes drifted URL/transport and default tool
                    settings)
                  </span>
                </label>
              )}

              {submitError && (
                <p className="text-xs text-destructive flex items-center gap-1.5">
                  <XCircle className="size-3.5 shrink-0" />
                  {submitError}
                </p>
              )}

              <button
                type="button"
                onClick={() => void handleSetup()}
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:bg-accent/90 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Setting up and testing connection...
                  </>
                ) : (
                  <>
                    <Sparkles className="size-3.5" />
                    {selected.alreadyInstalled
                      ? 'Update & test connection'
                      : 'Set up & test connection'}
                  </>
                )}
              </button>
            </div>
          )}

          {step === 'result' && result && (
            <div className="space-y-4">
              <div
                className={`flex items-start gap-3 p-4 rounded-xl border ${
                  result.success
                    ? 'border-green-500/30 bg-green-500/5'
                    : 'border-destructive/30 bg-destructive/5'
                }`}
              >
                {result.success ? (
                  <CheckCircle2 className="size-5 text-green-500 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="size-5 text-destructive shrink-0 mt-0.5" />
                )}
                <div className="space-y-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {result.success
                      ? `${result.toolsDiscovered} tools discovered`
                      : 'Connection failed'}
                  </p>
                  {result.success ? (
                    <p className="text-xs text-muted-foreground">
                      {result.created
                        ? 'Server registered'
                        : result.updated
                          ? 'Server updated'
                          : 'Server ready'}
                      {' · '}
                      {result.serverId}
                    </p>
                  ) : (
                    <p className="text-xs text-destructive">{result.error ?? 'Unknown error'}</p>
                  )}
                </div>
              </div>

              {result.corrections.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
                    Applied
                  </p>
                  <ul className="text-[11px] text-muted-foreground space-y-1 list-disc list-inside">
                    {result.corrections.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                onClick={handleDone}
                className="w-full px-4 py-2 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:bg-accent/90 transition-colors cursor-pointer"
              >
                {result.success ? 'Done' : 'Try again'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function RecipeCard({
  recipe,
  onSetup
}: {
  recipe: McpRecipeCatalogEntry
  onSetup: () => void
}): React.JSX.Element {
  const statusLabel = recipe.alreadyInstalled
    ? recipe.apiKeyConfigured
      ? recipe.enabled
        ? 'Installed'
        : 'Installed · disabled'
      : 'Needs API key'
    : 'Not installed'

  const statusTone = recipe.alreadyInstalled
    ? recipe.apiKeyConfigured && recipe.enabled
      ? 'bg-green-500/15 text-green-600 dark:text-green-400'
      : recipe.apiKeyConfigured
        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
    : 'bg-muted text-muted-foreground'

  return (
    <div className="p-4 rounded-xl border border-border bg-muted/10 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {recipe.transport === 'http' || recipe.transport === 'sse' ? (
            <Globe className="size-4 text-muted-foreground shrink-0 mt-0.5" />
          ) : (
            <Server className="size-4 text-muted-foreground shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-foreground">{recipe.name}</h3>
              <span className={`text-[9px] px-1.5 py-0.5 rounded font-medium ${statusTone}`}>
                {statusLabel}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
              {recipe.description}
            </p>
            <p className="text-[10px] text-muted-foreground mt-1.5 font-mono">
              {recipe.transport.toUpperCase()}
              {recipe.requiresApiKey ? ' · API key required' : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onSetup}
          className="shrink-0 px-3 py-1.5 rounded-lg bg-accent text-accent-foreground text-xs font-medium hover:bg-accent/90 transition-colors cursor-pointer"
        >
          {recipe.alreadyInstalled ? 'Configure' : 'Set up'}
        </button>
      </div>
    </div>
  )
}
