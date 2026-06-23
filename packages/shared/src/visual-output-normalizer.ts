export type RichVisualLanguage = 'mermaid' | 'chart' | 'chartjs'

const RICH_VISUAL_LANGUAGES = new Set<RichVisualLanguage>(['mermaid', 'chart', 'chartjs'])

const MERMAID_START_RE =
  /^\s*(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(?:-v2)?|erDiagram|gantt|journey|mindmap|pie|gitGraph|timeline|quadrantChart|requirementDiagram|C4Context|xychart-beta|sankey-beta|block-beta|packet-beta|kanban)\b/i

function isRichVisualLanguage(value: string | undefined): value is RichVisualLanguage {
  return Boolean(value && RICH_VISUAL_LANGUAGES.has(value.toLowerCase() as RichVisualLanguage))
}

function countLines(value: string): number {
  if (!value) return 0
  return value.split(/\r?\n/).length - 1
}

function trimVisualPreamble(body: string, language: RichVisualLanguage): string {
  const normalizedBody = body.replace(/^\s+/, '')
  if (!normalizedBody) return ''

  if (language === 'mermaid') {
    const lines = normalizedBody.split(/\r?\n/)
    const firstVisualLineIndex = lines.findIndex((line) => MERMAID_START_RE.test(line))
    if (firstVisualLineIndex > 0) {
      return lines.slice(firstVisualLineIndex).join('\n').trim()
    }
    return normalizedBody.trim()
  }

  const firstObjectStart = normalizedBody.indexOf('{')
  if (firstObjectStart > 0) {
    return normalizedBody.slice(firstObjectStart).trim()
  }

  return normalizedBody.trim()
}

function unwrapNestedRichFence(body: string, language: RichVisualLanguage): string {
  const nestedFenceMatch = body.match(
    /^ {0,3}(`{3,}|~{3,})\s*(mermaid|chart|chartjs)\b[^\n]*\n([\s\S]*?)\n\1[ \t]*$/i
  )
  if (!nestedFenceMatch) return body

  const nestedLanguage = nestedFenceMatch[2]?.toLowerCase()
  if (!isRichVisualLanguage(nestedLanguage) || nestedLanguage !== language) {
    return body
  }

  return nestedFenceMatch[3]?.trim() ?? body
}

function buildCanonicalFence(
  language: RichVisualLanguage,
  body: string,
  isClosed: boolean
): string {
  const cleanedBody = trimVisualPreamble(unwrapNestedRichFence(body, language), language)
  const canonicalBody = cleanedBody ? `${cleanedBody}\n` : ''
  return isClosed
    ? `\`\`\`${language}\n${canonicalBody}\`\`\``
    : `\`\`\`${language}\n${canonicalBody}`
}

function normalizeInlineVisualFence(line: string): string {
  const inlineFenceMatch = line.match(
    /^(\s*)(`{3,}|~{3,})\s*(mermaid|chart|chartjs)\b(?:[^\S\r\n]+(.+))$/i
  )
  if (!inlineFenceMatch) return line

  const indent = inlineFenceMatch[1] ?? ''
  const language = inlineFenceMatch[3]?.toLowerCase()
  const inlineBody = inlineFenceMatch[4]?.trim()

  if (!inlineBody || !isRichVisualLanguage(language)) return line

  return `${indent}\`\`\`${language}\n${trimVisualPreamble(inlineBody, language)}`
}

function normalizeStandaloneFunctionMarkup(segment: string): string {
  let normalized = segment

  normalized = normalized.replace(
    /<tool_call\b[^>]*>\s*<function(?:\s+name)?\s*=\s*["']?(mermaid|chart|chartjs)["']?\s*>\s*([\s\S]*?)\s*(?:<\/function>\s*)?<\/tool_call>/gi,
    (_match, language: string, body: string) =>
      buildCanonicalFence(language.toLowerCase() as RichVisualLanguage, body, true)
  )

  normalized = normalized.replace(
    /<tool_call\b[^>]*>\s*<function(?:\s+name)?\s*=\s*["']?(mermaid|chart|chartjs)["']?\s*>\s*([\s\S]*)$/gi,
    (_match, language: string, body: string) =>
      buildCanonicalFence(language.toLowerCase() as RichVisualLanguage, body, false)
  )

  normalized = normalized.replace(
    /<function(?:\s+name)?\s*=\s*["']?(mermaid|chart|chartjs)["']?\s*>\s*([\s\S]*?)\s*<\/function>/gi,
    (_match, language: string, body: string) =>
      buildCanonicalFence(language.toLowerCase() as RichVisualLanguage, body, true)
  )

  normalized = normalized.replace(
    /<function(?:\s+name)?\s*=\s*["']?(mermaid|chart|chartjs)["']?\s*>\s*([\s\S]*)$/gi,
    (_match, language: string, body: string) =>
      buildCanonicalFence(language.toLowerCase() as RichVisualLanguage, body, false)
  )

  return normalized
}

/**
 * Repairs common rich-visual formatting mistakes without touching ordinary code blocks.
 *
 * The output stays Markdown-first: any recovered Mermaid or chart candidate is
 * rewritten into a canonical fenced block so the renderer can keep one stable
 * visual container while the response continues streaming.
 */
export function normalizeRichVisualOutput(content: string): string {
  if (!content.trim()) return content

  const lines = content.split(/\r?\n/)
  const output: string[] = []
  const textBuffer: string[] = []
  let activeFence:
    | {
        marker: '`' | '~'
        length: number
      }
    | undefined

  const flushTextBuffer = () => {
    if (textBuffer.length === 0) return
    const normalizedSegment = normalizeStandaloneFunctionMarkup(textBuffer.join('\n'))
    output.push(...normalizedSegment.split('\n'))
    textBuffer.length = 0
  }

  for (const rawLine of lines) {
    const line = normalizeInlineVisualFence(rawLine)

    if (activeFence) {
      output.push(line)
      const closingMatch = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
      if (
        closingMatch &&
        closingMatch[1][0] === activeFence.marker &&
        closingMatch[1].length >= activeFence.length
      ) {
        activeFence = undefined
      }
      continue
    }

    const openingMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (openingMatch) {
      flushTextBuffer()
      output.push(line)
      activeFence = {
        marker: openingMatch[1][0] as '`' | '~',
        length: openingMatch[1].length
      }
      continue
    }

    textBuffer.push(line)
  }

  flushTextBuffer()

  const normalized = output.join('\n')
  return normalized.endsWith('\n') || !content.endsWith('\n') ? normalized : `${normalized}\n`
}

export function extractRichVisualLanguage(infoString: string): RichVisualLanguage | null {
  const language = infoString.trim().split(/\s+/, 1)[0]?.toLowerCase()
  return isRichVisualLanguage(language) ? language : null
}

export function isRichVisualCandidate(content: string): boolean {
  const normalized = normalizeRichVisualOutput(content)
  const lines = normalized.split(/\r?\n/)

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const openingMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (openingMatch && extractRichVisualLanguage(openingMatch[2] ?? '')) {
      return true
    }
  }

  return false
}

export function countRichVisualRecoveryLines(before: string, after: string): number {
  return Math.max(0, countLines(after) - countLines(before))
}
