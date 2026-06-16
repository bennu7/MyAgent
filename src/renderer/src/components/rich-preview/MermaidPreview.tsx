import { useState, useEffect, useRef } from 'react'
import { getMermaidTheme } from '../../lib/theme/mermaid-theme'
import { useResolvedTheme } from '../../hooks/useResolvedTheme'
import { useElementVisibility } from '../../hooks/useElementVisibility'
import { RichPreviewShell } from './RichPreviewShell'
import { RichPreviewError } from './RichPreviewError'
import { Loader2, Terminal } from 'lucide-react'
import { useChatSessionStore } from '../../stores/chat-session-store'

interface MermaidPreviewProps {
  source: string
  title?: string
}

/**
 * Wraps long single-line label text by inserting <br/> tags at word boundaries.
 */
function wrapText(text: string, max: number = 25): string {
  if (
    text.length <= max ||
    text.includes('<br') ||
    text.includes('\n') ||
    text.startsWith('http') ||
    !text.includes(' ')
  ) {
    return text
  }

  const words = text.split(' ')
  let currentLine = ''
  const lines: string[] = []

  for (const word of words) {
    if ((currentLine + (currentLine ? ' ' : '') + word).length > max) {
      if (currentLine) {
        lines.push(currentLine)
        currentLine = word
      } else {
        lines.push(word)
        currentLine = ''
      }
    } else {
      currentLine += (currentLine ? ' ' : '') + word
    }
  }
  if (currentLine) {
    lines.push(currentLine)
  }

  return lines.join('<br/>')
}

/**
 * Preprocesses Mermaid flowchart source by wrapping node labels that exceed a certain length.
 */
function preprocessMermaidSource(source: string, maxLength: number = 25): string {
  let processed = source

  // Pattern 1: Double brackets {{text}} or ((text)) or [[text]]
  processed = processed.replace(
    /(\{\{|\(\(|\[\[)\s*("`|"`|`"|`"|"|')?([^"}]+)\2\s*(\}\}|\)\)|\]\])/g,
    (_match, open, quote, text, close) => {
      const q = quote || ''
      return `${open}${q}${wrapText(text, maxLength)}${q}${close}`
    }
  )

  // Pattern 2: Single brackets ["text"] or ("text")
  processed = processed.replace(
    /(\[|\(|\{)\s*("`|"`|`"|`"|"|')([^"`']+)\2\s*(\]|\)|\})/g,
    (_match, open, quote, text, close) => {
      return `${open}${quote}${wrapText(text, maxLength)}${quote}${close}`
    }
  )

  // Pattern 3: Simple brackets [text] or (text) or {text}
  processed = processed.replace(
    /(\[|\(|\{)([^\]\)\}"'`]+)(\]|\)|\})/g,
    (match, open, text, close) => {
      if (text.trim() === '-->' || text.trim() === '---' || text.trim().startsWith('-')) {
        return match
      }
      return `${open}${wrapText(text, maxLength)}${close}`
    }
  )

  // Pattern 4: Sanitize flowchart edge labels wrapped in pipe symbols.
  // Standard Mermaid parser rejects raw double quotes and special characters (like parentheses)
  // inside unquoted `|...|` edge labels. We ensure all edge labels are wrapped in double quotes
  // and inner double quotes are sanitized.
  if (/^\s*(flowchart|graph)\b/m.test(processed)) {
    processed = processed.replace(/\|([^|]+)\|/g, (_match, labelText) => {
      return `|${preprocessLabel(labelText)}|`
    })
  }

  return processed
}

/**
 * Preprocesses a single edge label (text between pipe symbols |...|) for flowcharts.
 * If the label is already enclosed in double quotes, we keep the outer quotes and
 * replace any unescaped inner double quotes with single quotes.
 * If the label is not enclosed, we wrap the entire label in double quotes and replace
 * any inner double quotes with single quotes to ensure safe parsing of special characters.
 */
function preprocessLabel(labelText: string): string {
  const trimmed = labelText.trim()
  const isEnclosed = trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2

  if (isEnclosed) {
    const innerText = trimmed.slice(1, -1)
    const sanitizedInner = innerText.replace(/(?<!\\)"/g, "'")
    return `"${sanitizedInner}"`
  } else {
    const sanitizedText = labelText.replace(/"/g, "'")
    return `"${sanitizedText}"`
  }
}

/**
 * Repairs a common model mistake in Mermaid flowcharts: linking subgraphs by their
 * multi-word titles (e.g. `subgraph Weekday Pattern` ... `Weekday Pattern -.-> Weekend Drop`).
 * A node/subgraph id may not contain spaces, so the bare-title reference triggers a parse
 * error. This assigns each spaced subgraph title a slug id with a quoted label and rewrites
 * bare references in edge lines to that id. No-op for non-flowchart diagrams and for
 * subgraphs that already declare an explicit `id[label]`.
 */
function fixFlowchartSubgraphRefs(source: string): string {
  if (!/^\s*(flowchart|graph)\b/m.test(source)) return source

  const titleToId: Record<string, string> = {}
  const rewritten = source.split('\n').map((line) => {
    const m = line.match(/^(\s*)subgraph\s+(.+?)\s*$/)
    if (!m) return line
    const indent = m[1]
    const rest = m[2].trim()
    if (/^[A-Za-z0-9_]+\s*[[({]/.test(rest)) return line // already `id[label]`
    const title = rest.replace(/^["']|["']$/g, '')
    if (!/\s/.test(title)) return line // single-token id is valid
    const id = title.replace(/[^\w]+/g, '_').replace(/^_+|_+$/g, '')
    if (!id) return line
    titleToId[title] = id
    return `${indent}subgraph ${id}["${title}"]`
  })

  const titles = Object.keys(titleToId).sort((a, b) => b.length - a.length)
  if (titles.length === 0) return source

  return rewritten
    .map((line) => {
      if (/^\s*subgraph\b/.test(line)) return line
      if (!/(--+>|-\.->|-\.-|==+>|--+|==+)/.test(line)) return line // edge lines only
      let l = line
      for (const title of titles) {
        const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        l = l.replace(
          new RegExp(`(^|\\s)${esc}(?=\\s|$)`, 'g'),
          (_m, pre) => `${pre}${titleToId[title]}`
        )
      }
      return l
    })
    .join('\n')
}

/**
 * Remaps AI-generated saturated node fill colors in `style` directives to a calm,
 * muted palette that reads well on dark and light surfaces.
 *
 * Models often emit vivid fills like `#ff6b6b` or `#ffa502` which clash with our
 * dark surfaces. We parse each hex fill, classify its hue bucket (red/orange/amber/
 * green/blue/purple/neutral), and replace it with a desaturated, theme-aware
 * equivalent that preserves the semantic intent without visual harshness.
 * Only `style <id> fill:#...` lines are affected; `color:` (text) is left alone
 * when calmer fills ensure adequate contrast automatically.
 */
function remapSaturatedFills(source: string, isDark: boolean): string {
  // Calm palette: [dark-mode fill, light-mode fill] per hue bucket
  const palette: Record<string, [string, string]> = {
    red: ['#4a1c1c', '#fee2e2'],
    orange: ['#3d2010', '#ffedd5'],
    amber: ['#3b2a10', '#fef3c7'],
    yellow: ['#2f2a10', '#fefce8'],
    green: ['#0f2a1e', '#dcfce7'],
    teal: ['#0f2a28', '#ccfbf1'],
    cyan: ['#0e2533', '#cffafe'],
    blue: ['#0f1f3d', '#dbeafe'],
    indigo: ['#1a1a3e', '#e0e7ff'],
    purple: ['#28103d', '#f3e8ff'],
    pink: ['#3d1028', '#fce7f3'],
    neutral: ['#27272a', '#f4f4f5']
  }
  const calmText = isDark ? '#e4e4e7' : '#1c1917' // zinc-200 / stone-900 — always legible

  function classifyHex(hex: string): string {
    const r = parseInt(hex.slice(1, 3), 16)
    const g = parseInt(hex.slice(3, 5), 16)
    const b = parseInt(hex.slice(5, 7), 16)
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const sat = max === 0 ? 0 : (max - min) / max
    if (sat < 0.2) return 'neutral' // near-gray, keep as neutral
    const h = (() => {
      if (max === r) return (60 * ((g - b) / (max - min)) + 360) % 360
      if (max === g) return 60 * ((b - r) / (max - min)) + 120
      return 60 * ((r - g) / (max - min)) + 240
    })()
    if (h < 15 || h >= 345) return 'red'
    if (h < 40) return 'orange'
    if (h < 65) return 'amber'
    if (h < 85) return 'yellow'
    if (h < 165) return 'green'
    if (h < 185) return 'teal'
    if (h < 200) return 'cyan'
    if (h < 255) return 'blue'
    if (h < 280) return 'indigo'
    if (h < 320) return 'purple'
    if (h < 345) return 'pink'
    return 'neutral'
  }

  // Only transform `style <id> ...` lines; leave other lines untouched.
  // - fill:   remap saturated hex → calm palette
  // - color:  always force calmText (handles both 6-digit and 3-digit hex, and named like #000)
  // - stroke: remap saturated hex → calm border (muted variant of the fill bucket)
  const calmBorder = isDark ? '#3f3f46' : '#d4d4d8' // zinc-700 / zinc-300 — neutral subtle border
  return source.replace(/^(\s*style\s+\S+\s+.*)$/gm, (line) => {
    return line
      .replace(/\bfill:(#[0-9a-fA-F]{3,6})\b/g, (_m, hex) => {
        const full =
          hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
        const bucket = classifyHex(full)
        const [darkFill, lightFill] = palette[bucket]
        return `fill:${isDark ? darkFill : lightFill}`
      })
      .replace(/\bcolor:(#[0-9a-fA-F]{3,6}|[a-z]+)\b/g, `color:${calmText}`)
      .replace(/\bstroke:(#[0-9a-fA-F]{3,6})\b/g, (_m, hex) => {
        const full =
          hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
        const bucket = classifyHex(full)
        // For neutral strokes keep a neutral border; for coloured strokes use a dim tint
        if (bucket === 'neutral') return `stroke:${calmBorder}`
        const [darkFill, lightFill] = palette[bucket]
        // Use fill colour at reduced opacity by mixing toward surface — just use fill as stroke for consistency
        return `stroke:${isDark ? darkFill : lightFill}`
      })
  })
}

/**
 * Renders a Mermaid diagram source string as an interactive SVG preview with dynamic theme sync.
 */
export default function MermaidPreview({ source, title }: MermaidPreviewProps) {
  const resolvedTheme = useResolvedTheme()
  const shellRef = useRef<HTMLDivElement>(null)
  const elementVisible = useElementVisibility(shellRef)

  const activeSessionId = useChatSessionStore((state) => state.activeSessionId)
  const isRunning = useChatSessionStore((state) =>
    activeSessionId ? !!state.runningSessionIds[activeSessionId] : false
  )

  const [svgHtml, setSvgHtml] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    if (!elementVisible || isRunning) return

    let isMounted = true

    const renderDiagram = async () => {
      setLoading(true)
      setError(null)
      try {
        const mermaidModule = await import('mermaid')
        const mermaid = mermaidModule.default

        // Clean configure Mermaid with active theme variables
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          themeVariables: getMermaidTheme().themeVariables,
          suppressErrorRendering: true,
          flowchart: {
            htmlLabels: true,
            wrappingWidth: 800
          }
        })

        // Generate unique alphanumeric ID (Mermaid requires it starts with a letter)
        const cleanId = `mermaid-${Math.random().toString(36).substring(2, 9)}`
        const isDarkTheme = resolvedTheme === 'dark' || resolvedTheme === 'dim'

        // Repair common model mistakes (subgraph linked by spaced title) before anything else
        const repairedSource = fixFlowchartSubgraphRefs(source)

        // Remap AI-generated saturated node colors to calm theme-aware palette.
        // Models commonly emit high-saturation fills like #ff6b6b or #ffa502 which look
        // harsh against our dark surfaces. We classify the hue bucket of each fill and
        // replace it with a muted, on-theme equivalent while preserving semantic intent.
        const calmSource = remapSaturatedFills(repairedSource, isDarkTheme)

        // Preprocess source text to automatically wrap long labels (exceeding 25 chars)
        const processedSource = preprocessMermaidSource(calmSource, 25)

        // Recolor inline `rect rgb(...)` / `rgba(...)` background blocks. Models often emit
        // these to group sequence-diagram sections, but hardcoded light fills render the
        // light message text unreadable on dark themes (and vice-versa). Swap them for a
        // subtle, theme-aware translucent tint that preserves the grouping cue while
        // keeping text legible.
        const themedSource = processedSource.replace(
          /\brect\s+rgba?\([^)]*\)/gi,
          isDarkTheme ? 'rect rgba(255, 255, 255, 0.045)' : 'rect rgba(0, 0, 0, 0.045)'
        )

        // Check syntax first
        try {
          await mermaid.parse(themedSource)
        } catch (parseErr: any) {
          throw new Error(parseErr?.message || 'Syntax error in Mermaid code.')
        }

        // Perform async SVG render
        let { svg } = await mermaid.render(cleanId, themedSource)

        // Post-process SVG to make foreignObject overflow visible (prevents clipping)
        svg = svg.replace(
          /<foreignObject\b/gi,
          '<foreignObject style="overflow: visible !important;" overflow="visible"'
        )

        // Inject distinct alternating background tints on subgraphs (clusters) that have
        // no explicit fill set. Mermaid renders clusters as <g class="cluster"> with a
        // <rect> inside. We append a <style> block inside the SVG that paints each
        // nth-of-type cluster rect with a subtle, theme-aware surface tint so nested
        // subgraphs are visually distinct without needing AI-authored style lines.
        const clusterTints = isDarkTheme
          ? ['rgba(30,30,40,0.6)', 'rgba(20,30,25,0.6)', 'rgba(30,20,25,0.6)', 'rgba(20,25,35,0.6)']
          : [
              'rgba(241,245,249,0.8)',
              'rgba(240,253,244,0.8)',
              'rgba(253,242,248,0.8)',
              'rgba(239,246,255,0.8)'
            ]
        const clusterStyle = clusterTints
          .map(
            (color, i) =>
              `g.cluster:nth-of-type(${clusterTints.length}n+${i + 1}) > rect { fill: ${color} !important; }`
          )
          .join(' ')
        svg = svg.replace('</svg>', `<style>${clusterStyle}</style></svg>`)

        if (isMounted) {
          setSvgHtml(svg)
          setLoading(false)
        }
      } catch (err: any) {
        console.error('Mermaid rendering failure:', err)
        if (isMounted) {
          setError(err?.message || 'Failed to render Mermaid diagram')
          setLoading(false)
        }
      }
    }

    renderDiagram()

    return () => {
      isMounted = false
    }
  }, [source, resolvedTheme, elementVisible, retryKey, isRunning])

  const handleRetry = () => {
    setRetryKey((prev) => prev + 1)
  }

  // Live Editor Preview during active agent streaming
  if (isRunning) {
    return (
      <div className="w-full my-4 rounded-xl border border-border bg-muted/20 overflow-hidden shadow-sm">
        {/* Editor Header */}
        <div className="flex items-center justify-between border-b border-border bg-panel/60 px-4 py-2.5 text-xs select-none">
          <div className="flex items-center gap-2 text-muted-foreground font-medium">
            <Terminal className="h-4.5 w-4.5 text-accent" />
            <span className="font-mono text-foreground/90">diagram.mmd</span>
          </div>
          <span className="text-[10px] uppercase tracking-wider font-semibold text-accent bg-accent/10 border border-accent/25 px-2 py-0.5 rounded-full animate-pulse">
            Streaming...
          </span>
        </div>
        {/* Code Block Container */}
        <div className="p-4 font-mono text-[13px] text-foreground/85 leading-relaxed bg-background/40 overflow-x-auto whitespace-pre select-all max-h-72 scrollbar-thin">
          {source}
        </div>
        {/* Info Footer */}
        <div className="px-4 py-2 border-t border-border bg-panel/20 text-[10px] text-muted-foreground/80 italic text-right select-none">
          Interactive diagram will render once the response completes
        </div>
      </div>
    )
  }

  // Fallback if not visible yet (IntersectionObserver lazy-load)
  if (!elementVisible) {
    return (
      <div
        ref={shellRef}
        className="w-full my-4 h-48 flex items-center justify-center border border-border bg-panel/30 rounded-xl"
      >
        <div className="flex flex-col items-center gap-2 text-muted-foreground text-xs">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          <span>Scroll to view diagram...</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <RichPreviewShell kind="mermaid" title={title} source={source} error={{ message: error }}>
        <RichPreviewError code="MERMAID_RENDER_FAILED" message={error} onRetry={handleRetry} />
      </RichPreviewShell>
    )
  }

  return (
    <div ref={shellRef} className="w-full my-mermaid-container">
      <style
        dangerouslySetInnerHTML={{
          __html: `
        /* React-level JSX style element injection (Definitif) */
        /* Bypass Mermaid sanitization and CSS compilers */
        /* Alternating row backgrounds (Mermaid v10 & v11 compatibility) */
        .my-mermaid-container .attributeBoxOdd,
        .my-mermaid-container [class*="attributeBoxOdd"],
        .my-mermaid-container rect.attributeBoxOdd,
        .my-mermaid-container .row-rect-odd path:not([fill="none"]),
        .my-mermaid-container [class*="row-rect-odd"] path:not([fill="none"]) {
          fill: var(--panel) !important;
          stroke: var(--border) !important;
        }
        .my-mermaid-container .attributeBoxEven,
        .my-mermaid-container [class*="attributeBoxEven"],
        .my-mermaid-container rect.attributeBoxEven,
        .my-mermaid-container .row-rect-even path:not([fill="none"]),
        .my-mermaid-container [class*="row-rect-even"] path:not([fill="none"]) {
          fill: var(--background) !important;
          stroke: var(--border) !important;
        }
        
        /* Alternating row borders (Mermaid v11) */
        .my-mermaid-container .row-rect-odd path:not([stroke="none"]),
        .my-mermaid-container [class*="row-rect-odd"] path:not([stroke="none"]),
        .my-mermaid-container .row-rect-even path:not([stroke="none"]),
        .my-mermaid-container [class*="row-rect-even"] path:not([stroke="none"]) {
          stroke: var(--border) !important;
        }
        
        .my-mermaid-container text,
        .my-mermaid-container tspan,
        .my-mermaid-container .nodeLabel,
        .my-mermaid-container .label,
        .my-mermaid-container .labelText,
        .my-mermaid-container span,
        .my-mermaid-container div {
          font-family: 'Inter', system-ui, -apple-system, sans-serif !important;
          font-size: 14px !important;
          line-height: 1.2 !important;
        }
        
        .my-mermaid-container text,
        .my-mermaid-container tspan {
          fill: var(--foreground) !important;
        }

        .my-mermaid-container .nodeLabel,
        .my-mermaid-container .label,
        .my-mermaid-container .labelText,
        .my-mermaid-container span,
        .my-mermaid-container div {
          color: var(--foreground) !important;
        }

        .my-mermaid-container foreignObject,
        .my-mermaid-container foreignobject {
          overflow: visible !important;
        }
        
        /* Notes now use a dark surface fill (see mermaid-theme.ts), so note text must be
           light to stay readable. */
        .my-mermaid-container .noteText,
        .my-mermaid-container .noteText tspan,
        .my-mermaid-container [class*="noteText"],
        .my-mermaid-container [class*="noteText"] tspan {
          fill: var(--foreground) !important;
        }
        
        .my-mermaid-container .entityLabel,
        .my-mermaid-container [class*="entityLabel"] {
          fill: var(--accent-foreground) !important;
        }
        
        .my-mermaid-container .relationshipLabel,
        .my-mermaid-container [class*="relationshipLabel"] {
          fill: var(--muted-foreground) !important;
        }
        
        .my-mermaid-container .relationshipLine,
        .my-mermaid-container [class*="relationshipLine"],
        .my-mermaid-container path.relationshipLine,
        .my-mermaid-container path {
          stroke: var(--foreground) !important;
        }
        
        .my-mermaid-container marker path,
        .my-mermaid-container [class*="marker"] path,
        .my-mermaid-container [id^="er-"] path {
          fill: var(--foreground) !important;
          stroke: var(--foreground) !important;
        }
      `
        }}
      />
      <RichPreviewShell kind="mermaid" title={title} source={source} error={null}>
        {loading ? (
          <div className="flex h-48 w-full items-center justify-center">
            <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin text-accent" />
              <span>Rendering diagram...</span>
            </div>
          </div>
        ) : (
          <div
            className="w-full overflow-x-auto flex justify-center py-2"
            dangerouslySetInnerHTML={{ __html: svgHtml }}
            style={{ maxWidth: '100%' }}
          />
        )}
      </RichPreviewShell>
    </div>
  )
}
