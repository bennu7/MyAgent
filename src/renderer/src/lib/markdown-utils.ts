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
