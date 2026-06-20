import { describe, expect, it } from 'vitest'
import {
  buildFocusedRootGuidance,
  extractFocusedRoot,
  resolvePathAgainstFocusedRoot,
  resolveToolCallFocusedPaths
} from '../governor/focused-root'

describe('focused root resolution', () => {
  const prompt =
    'fokus pada folder pada folder scratch/tool-calls-test, lalu analisis struktur project ini dan dokumentasikan arsitektur di src/ARCHITECTURE-v4.md.'

  it('extracts the explicitly focused subproject from the session prompt', () => {
    expect(extractFocusedRoot(prompt)).toBe('scratch/tool-calls-test')
  })

  it('resolves short relative paths from the focused root', () => {
    expect(
      resolvePathAgainstFocusedRoot({
        value: 'src',
        focusedRoot: 'scratch/tool-calls-test',
        projectRoot: '/repo'
      })
    ).toBe('scratch/tool-calls-test/src')

    expect(
      resolvePathAgainstFocusedRoot({
        value: 'src/ARCHITECTURE-v4.md',
        focusedRoot: 'scratch/tool-calls-test',
        projectRoot: '/repo'
      })
    ).toBe('scratch/tool-calls-test/src/ARCHITECTURE-v4.md')
  })

  it('does not prefix paths already rooted at the focused directory', () => {
    expect(
      resolvePathAgainstFocusedRoot({
        value: 'scratch/tool-calls-test/src/services/api.ts',
        focusedRoot: 'scratch/tool-calls-test',
        projectRoot: '/repo'
      })
    ).toBe('scratch/tool-calls-test/src/services/api.ts')
  })

  it('redirects accidental project-root absolute paths into the focused root', () => {
    expect(
      resolvePathAgainstFocusedRoot({
        value: '/repo/src',
        focusedRoot: 'scratch/tool-calls-test',
        projectRoot: '/repo'
      })
    ).toBe('scratch/tool-calls-test/src')
  })

  it('rewrites filesystem tool arguments before dispatch', () => {
    const resolved = resolveToolCallFocusedPaths({
      toolCall: {
        id: 'call-1',
        name: 'getProjectTree',
        args: { directory: 'src', max_depth: 5 }
      },
      focusedRoot: 'scratch/tool-calls-test',
      projectRoot: '/repo'
    })

    expect(resolved.args.directory).toBe('scratch/tool-calls-test/src')
  })

  it('includes the focused root and relative-path example in prompt guidance', () => {
    const guidance = buildFocusedRootGuidance('scratch/tool-calls-test', false)

    expect(guidance).toContain('scratch/tool-calls-test')
    expect(guidance).toContain('"src" berarti "scratch/tool-calls-test/src"')
  })
})
