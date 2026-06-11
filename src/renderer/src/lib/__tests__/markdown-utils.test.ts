import { describe, it, expect } from 'vitest'
import { extractMarkdownHeadings, slugifyHeading } from '../markdown-utils'

describe('slugifyHeading', () => {
  it('should format simple text to a lowercase slug', () => {
    expect(slugifyHeading('Hello World')).toBe('hello-world')
  })

  it('should strip markdown characters', () => {
    expect(slugifyHeading('Heading `code` and *bold*')).toBe('heading-code-and-bold')
  })

  it('should support non-latin characters and numbers', () => {
    expect(slugifyHeading('Version 2.0 & Status')).toBe('version-20-status')
  })
})

describe('extractMarkdownHeadings', () => {
  it('should extract h1, h2, and h3 headings', () => {
    const markdown = `
# Main Title
## Subsection
### Sub-subsection
#### H4 to ignore
    `
    const headings = extractMarkdownHeadings(markdown, 'prefix')
    expect(headings).toHaveLength(3)
    expect(headings[0]).toEqual({ depth: 1, text: 'Main Title', id: 'prefix-main-title', line: 2 })
    expect(headings[1]).toEqual({ depth: 2, text: 'Subsection', id: 'prefix-subsection', line: 3 })
    expect(headings[2]).toEqual({
      depth: 3,
      text: 'Sub-subsection',
      id: 'prefix-sub-subsection',
      line: 4
    })
  })

  it('should ignore headings inside fenced code blocks', () => {
    const markdown = `
# Real Heading
\`\`\`markdown
# Code Block Heading
## Another Code Block Heading
\`\`\`
## Another Real Heading
    `
    const headings = extractMarkdownHeadings(markdown, 'prefix')
    expect(headings).toHaveLength(2)
    expect(headings[0].text).toBe('Real Heading')
    expect(headings[1].text).toBe('Another Real Heading')
  })

  it('should handle duplicate heading IDs by appending counts', () => {
    const markdown = `
# My Title
# My Title
# My Title
    `
    const headings = extractMarkdownHeadings(markdown, 'prefix')
    expect(headings).toHaveLength(3)
    expect(headings[0].id).toBe('prefix-my-title')
    expect(headings[1].id).toBe('prefix-my-title-2')
    expect(headings[2].id).toBe('prefix-my-title-3')
  })
})
