export interface MarkdownHeading {
  depth: number
  text: string
  id: string
  line?: number
}

export function slugifyHeading(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[`*_~]/g, '')
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .trim()
      .replace(/\s+/g, '-') || 'section'
  )
}

export function extractMarkdownHeadings(content: string, idPrefix: string): MarkdownHeading[] {
  const headings: MarkdownHeading[] = []
  const occurrences = new Map<string, number>()
  let insideFence = false
  const lines = content.split('\n')

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      insideFence = !insideFence
      continue
    }
    if (insideFence) continue

    const match = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) continue

    const text = match[2].replace(/[`*_~]/g, '').trim()
    const slug = slugifyHeading(text)
    const occurrence = (occurrences.get(slug) ?? 0) + 1
    occurrences.set(slug, occurrence)
    headings.push({
      depth: match[1].length,
      text,
      id: `${idPrefix}-${slug}${occurrence > 1 ? `-${occurrence}` : ''}`,
      line: i + 1
    })
  }

  return headings
}

/**
 * Extracts plain text from React children nodes, handling syntax-highlighted code
 * where the DOM tree may contain nested spans and text nodes.
 */
export function extractTextFromChildren(children: unknown): string {
  if (typeof children === 'string') return children
  if (typeof children === 'number') return String(children)
  if (!children) return ''
  if (Array.isArray(children)) return children.map(extractTextFromChildren).join('')
  const el = children as { props?: { children?: unknown } }
  if (el.props?.children) return extractTextFromChildren(el.props.children)
  return ''
}

/** Heuristic: returns true when the text looks like a file path or short reference. */
function isLikelyShortReference(value: string): boolean {
  const text = value.trim()
  if (!text || text.length > 180 || /\s/.test(text)) return false

  return (
    /^https?:\/\/\S+$/.test(text) ||
    /^(src|packages|app|lib|components|pages|main|renderer|preload|public|resources)\//.test(
      text
    ) ||
    /^[\w./-]+\.(tsx?|jsx?|json|md|css|scss|html|sql|go|rs|py|yml|yaml)$/.test(text)
  )
}

/**
 * Normalises fenced blocks that are actually file-path references.
 *
 * Short path-like strings (e.g. `app/layout.tsx`) inside triple back-ticks
 * should render as inline `<code>` chips, not stacked on their own line.
 * Also strips stray lone dots that sometimes appear after path references.
 */
export function normalizeShortPathFences(content: string): string {
  return content
    .replace(
      /([^\n]*?)\s*\(\s*\n```[^\n]*\n([^\n`]+)\n```\s*\n\)/g,
      (match, label: string, path: string) => {
        const normalizedPath = path.trim()
        if (!isLikelyShortReference(normalizedPath)) return match
        return `${label.trim()} (\`${normalizedPath}\`)`
      }
    )
    .replace(/^\s*\.\s*$/gm, '')
}
