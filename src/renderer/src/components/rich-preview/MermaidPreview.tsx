import { useState, useEffect, useRef } from 'react'
import { getMermaidTheme } from '../../lib/theme/mermaid-theme'
import { useResolvedTheme } from '../../hooks/useResolvedTheme'
import { useElementVisibility } from '../../hooks/useElementVisibility'
import { RichPreviewShell } from './RichPreviewShell'
import { RichPreviewError } from './RichPreviewError'
import { Loader2 } from 'lucide-react'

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

  return processed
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
 * Renders a Mermaid diagram source string as an interactive SVG preview with dynamic theme sync.
 */
export default function MermaidPreview({ source, title }: MermaidPreviewProps) {
  const resolvedTheme = useResolvedTheme()
  const shellRef = useRef<HTMLDivElement>(null)
  const elementVisible = useElementVisibility(shellRef)

  const [svgHtml, setSvgHtml] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    if (!elementVisible) return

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

        // Repair common model mistakes (subgraph linked by spaced title) before anything else
        const repairedSource = fixFlowchartSubgraphRefs(source)

        // Preprocess source text to automatically wrap long labels (exceeding 25 chars)
        const processedSource = preprocessMermaidSource(repairedSource, 25)

        // Recolor inline `rect rgb(...)` / `rgba(...)` background blocks. Models often emit
        // these to group sequence-diagram sections, but hardcoded light fills render the
        // light message text unreadable on dark themes (and vice-versa). Swap them for a
        // subtle, theme-aware translucent tint that preserves the grouping cue while
        // keeping text legible.
        const isDarkTheme = resolvedTheme === 'dark' || resolvedTheme === 'dim'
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
  }, [source, resolvedTheme, elementVisible, retryKey])

  const handleRetry = () => {
    setRetryKey((prev) => prev + 1)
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
