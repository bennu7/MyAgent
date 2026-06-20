import { describe, expect, it } from 'vitest'
import {
  discoverTargets,
  markInspected,
  markModified,
  markVerified,
  markSkipped,
  getUnresolvedTargets,
  getUninspectedTargets,
  allTargetsInspectedOrResolved,
  getCoverageSummary,
  formatCoverageNotice
} from '../target-coverage'
import type { TargetCoverageEntry } from '../target-coverage'

describe('Target Coverage Ledger', () => {
  it('discovery adds entries for new paths and deduplicates by normalization', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['src/services/api.ts', 'src/services/logger.ts'], 1)

    expect(ledger).toHaveLength(2)
    expect(ledger[0].path).toBe('src/services/api.ts')
    expect(ledger[0].status).toBe('discovered')
    expect(ledger[0].discoveredAtStep).toBe(1)

    discoverTargets(ledger, ['./src/services/api.ts', 'src/services/cache-service.ts'], 2)

    expect(ledger).toHaveLength(3)
    expect(ledger.find((e) => e.path === 'src/services/api.ts')?.status).toBe('discovered')
  })

  it('markInspected transitions from discovered to inspected', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['src/services/user-service.ts'], 1)
    markInspected(ledger, 'src/services/user-service.ts', 2)

    expect(ledger[0].status).toBe('inspected')
    expect(ledger[0].inspectedAtStep).toBe(2)
  })

  it('markModified transitions from discovered or inspected to modified', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markModified(ledger, 'a.ts', 3)
    markModified(ledger, 'b.ts', 3)

    expect(ledger.find((e) => e.path === 'a.ts')?.status).toBe('modified')
    expect(ledger.find((e) => e.path === 'b.ts')?.status).toBe('modified')
    expect(ledger.find((e) => e.path === 'a.ts')?.modifiedAtStep).toBe(3)
  })

  it('markModified auto-adds undiscovered paths to the ledger', () => {
    const ledger: TargetCoverageEntry[] = []
    markModified(ledger, 'new-file.md', 5)

    expect(ledger).toHaveLength(1)
    expect(ledger[0].path).toBe('new-file.md')
    expect(ledger[0].status).toBe('modified')
    expect(ledger[0].modifiedAtStep).toBe(5)
  })

  it('markSkipped transitions from discovered with a reason', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['test-file.ts'], 1)
    markSkipped(ledger, 'test-file.ts', 'test fixture excluded from production')

    expect(ledger[0].status).toBe('skipped')
    expect(ledger[0].reason).toBe('test fixture excluded from production')
  })

  it('markInspected and markSkipped ignore paths outside the ledger, markModified auto-adds', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['existing.ts'], 1)

    markInspected(ledger, 'nonexistent.ts', 2)
    markSkipped(ledger, 'nonexistent.ts', 'reason')

    expect(ledger).toHaveLength(1)
    expect(ledger[0].status).toBe('discovered')

    markModified(ledger, 'new-file.ts', 3)
    expect(ledger).toHaveLength(2)
    expect(ledger[1].path).toBe('new-file.ts')
    expect(ledger[1].status).toBe('modified')
  })

  it('status transitions are monotonic and cannot regress', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['file.ts'], 1)
    markInspected(ledger, 'file.ts', 2)
    markModified(ledger, 'file.ts', 3)

    markInspected(ledger, 'file.ts', 4)
    expect(ledger[0].status).toBe('modified')

    markSkipped(ledger, 'file.ts', 'late skip')
    expect(ledger[0].status).toBe('modified')
  })

  it('markVerified transitions from modified to verified', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['file.ts'], 1)
    markInspected(ledger, 'file.ts', 2)
    markModified(ledger, 'file.ts', 3)
    markVerified(ledger, 'file.ts')

    expect(ledger[0].status).toBe('verified')
  })

  it('getUnresolvedTargets returns entries not at modified/verified/skipped for edit tasks', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts', 'd.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markModified(ledger, 'b.ts', 3)
    markSkipped(ledger, 'c.ts', 'test')

    const unresolved = getUnresolvedTargets(ledger, 'targeted_edit')
    expect(unresolved).toHaveLength(2)
    expect(unresolved.map((e) => e.path)).toContain('a.ts')
    expect(unresolved.map((e) => e.path)).toContain('d.ts')
  })

  it('getUnresolvedTargets treats inspected as resolved for analysis tasks', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts', 'd.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markModified(ledger, 'b.ts', 3)
    markSkipped(ledger, 'c.ts', 'test')

    const unresolved = getUnresolvedTargets(ledger, 'codebase_analysis')
    expect(unresolved).toHaveLength(1)
    expect(unresolved[0].path).toBe('d.ts')
  })

  it('getUnresolvedTargets treats inspected as resolved for explicit_audit', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts'], 1)
    markInspected(ledger, 'a.ts', 2)

    const unresolved = getUnresolvedTargets(ledger, 'explicit_audit')
    expect(unresolved).toHaveLength(1)
    expect(unresolved[0].path).toBe('b.ts')
  })

  it('getUninspectedTargets returns entries not at inspected or higher', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markModified(ledger, 'b.ts', 3)

    const uninspected = getUninspectedTargets(ledger)
    expect(uninspected).toHaveLength(1)
    expect(uninspected[0].path).toBe('c.ts')
  })

  it('allTargetsInspectedOrResolved returns true only when every target is resolved', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts'], 1)

    expect(allTargetsInspectedOrResolved(ledger)).toBe(false)

    markInspected(ledger, 'a.ts', 2)
    expect(allTargetsInspectedOrResolved(ledger)).toBe(false)

    markInspected(ledger, 'b.ts', 3)
    expect(allTargetsInspectedOrResolved(ledger)).toBe(true)
  })

  it('getCoverageSummary computes correct counts for edit tasks', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markModified(ledger, 'b.ts', 3)
    markVerified(ledger, 'b.ts')
    markSkipped(ledger, 'c.ts', 'test')

    const summary = getCoverageSummary(ledger, 'targeted_edit')
    expect(summary.total).toBe(5)
    expect(summary.discovered).toBe(2)
    expect(summary.inspected).toBe(1)
    expect(summary.modified).toBe(0)
    expect(summary.verified).toBe(1)
    expect(summary.skipped).toBe(1)
    expect(summary.unresolved).toBe(3)
  })

  it('getCoverageSummary counts only discovered as unresolved for analysis tasks', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markModified(ledger, 'b.ts', 3)
    markVerified(ledger, 'b.ts')
    markSkipped(ledger, 'c.ts', 'test')

    const summary = getCoverageSummary(ledger, 'codebase_analysis')
    expect(summary.total).toBe(5)
    expect(summary.discovered).toBe(2)
    expect(summary.inspected).toBe(1)
    expect(summary.unresolved).toBe(2)
  })

  it('formatCoverageNotice lists unresolved targets in English', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts'], 1)
    markModified(ledger, 'a.ts', 2)

    const summary = getCoverageSummary(ledger, 'targeted_edit')
    const unresolved = getUnresolvedTargets(ledger, 'targeted_edit')
    const notice = formatCoverageNotice(summary, unresolved, true, 'targeted_edit')

    expect(notice).toContain('3 found')
    expect(notice).toContain('2 unresolved')
    expect(notice).toContain('b.ts (discovered)')
    expect(notice).toContain('c.ts (discovered)')
  })

  it('formatCoverageNotice reports full completion when all targets are resolved', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts'], 1)
    markModified(ledger, 'a.ts', 2)

    const summary = getCoverageSummary(ledger, 'targeted_edit')
    const notice = formatCoverageNotice(
      summary,
      getUnresolvedTargets(ledger, 'targeted_edit'),
      true,
      'targeted_edit'
    )

    expect(notice).toContain('All 1 targets were processed')
  })

  it('formatCoverageNotice in Indonesian lists unresolved targets', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts'], 1)
    markModified(ledger, 'a.ts', 2)

    const summary = getCoverageSummary(ledger, 'targeted_edit')
    const unresolved = getUnresolvedTargets(ledger, 'targeted_edit')
    const notice = formatCoverageNotice(summary, unresolved, false, 'targeted_edit')

    expect(notice).toContain('ditemukan')
    expect(notice).toContain('selesai')
    expect(notice).toContain('belum diselesaikan')
  })

  it('formatCoverageNotice shows no unresolved for analysis tasks with all inspected', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['a.ts', 'b.ts', 'c.ts'], 1)
    markInspected(ledger, 'a.ts', 2)
    markInspected(ledger, 'b.ts', 3)
    markInspected(ledger, 'c.ts', 4)

    const summary = getCoverageSummary(ledger, 'codebase_analysis')
    const unresolved = getUnresolvedTargets(ledger, 'codebase_analysis')
    const notice = formatCoverageNotice(summary, unresolved, true, 'codebase_analysis')

    expect(unresolved).toHaveLength(0)
    expect(notice).toContain('All 3 targets were processed')
  })

  it('normalized relative and absolute paths do not create duplicate entries', () => {
    const ledger: TargetCoverageEntry[] = []
    discoverTargets(ledger, ['./src/x.ts', 'src/x.ts', '/abs/path/src/x.ts'], 1)

    expect(ledger).toHaveLength(2)
    expect(ledger.find((e) => e.path === 'src/x.ts')).toBeDefined()
    expect(ledger.find((e) => e.path === '/abs/path/src/x.ts')).toBeDefined()
  })
})
