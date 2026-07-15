import { describe, it, expect } from 'vitest'
import { buildAugmentedPath } from '../effective-path'

describe('buildAugmentedPath', () => {
  it('prepends common macOS IDE and toolchain locations', () => {
    const path = buildAugmentedPath({
      basePath: '/usr/bin:/bin',
      homeDir: '/Users/tester'
    })

    expect(path.startsWith('/opt/homebrew/bin:/usr/local/bin:/Users/tester/.local/bin:')).toBe(true)
    expect(path).toContain('/Users/tester/Library/Application Support/JetBrains/Toolbox/scripts')
    expect(path.endsWith('/usr/bin:/bin')).toBe(true)
  })

  it('returns the base path unchanged on linux', () => {
    const originalPlatform = process.platform
    Object.defineProperty(process, 'platform', { value: 'linux' })

    try {
      expect(buildAugmentedPath({ basePath: '/usr/bin:/bin' })).toBe('/usr/bin:/bin')
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform })
    }
  })
})
