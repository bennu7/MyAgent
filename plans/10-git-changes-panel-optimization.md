# 10 — Git Changes Panel Optimization

> **Status:** ⚙️ In Progress (foundation complete; Tier 1–3 pending)  
> **Priority:** Medium (UX polish + perf for daily dock usage)  
> **Scope:** `WorkspaceChangesPane`, `git-changes-store`, `git-ipc`, `external-editors`  
> **Created:** 2026-07-15  
> **Created by:** composer2.5  
> **Related:** `useGitChangesSync`, `git-file-diff-scope.ts`, `git-diff-cache.ts`

---

## 1. Executive Summary

The workspace **Changes** dock tab is production-usable: shared git state, lazy per-file
diffs, IDE integration, and semantic status badges. This plan tracks **remaining**
incremental optimizations — not a rewrite.

Goal: keep expand-all and line-navigation fast and predictable while polishing
daily-use UX (expand state, partial expand icon, deleted-file behavior).

---

## 2. Completed (do not regress)

| Item                    | Summary                                                                  |
| ----------------------- | ------------------------------------------------------------------------ |
| Shared git store        | Single source for badge + Changes panel (`git-changes-store`)            |
| Smart polling           | 20s dock open / 60s closed + focus debounce refresh                      |
| Decouple from terminal  | Changes tab independent of PTY session                                   |
| Remember last dock tab  | Terminal vs Changes persists across close/reopen                         |
| Parallel expand-all     | Concurrency limit (`DIFF_LOAD_CONCURRENCY = 3`)                          |
| Line numbers in diff    | Old/New gutter columns                                                   |
| Parse diff cache        | `buildParsedFileDiff` cached in store; no double parse                   |
| Stale-while-revalidate  | Background refresh keeps cached snapshot visible                         |
| Diff cache invalidation | `git-diff-cache` keyed by path + codes + staged + kind                   |
| Click line → IDE        | `workspace:open-file` with project workspace context                     |
| IDE auto-detect         | `which` for `code`, `cursor`, `zed`, `agy-ide`, JetBrains, etc.          |
| IDE dropdown            | Changes header only; `localStorage` preference; devicon where available  |
| Per-editor CLI          | Zed `path:line:1`, Antigravity `agy-ide`, WebStorm `project --line file` |
| Diff 1 call per file    | Porcelain XY → single scope (`git-file-diff-scope.ts`)                   |
| Badge **N** (green)     | Untracked files; tooltip "New file (untracked)"                          |
| Deleted file UX         | Gutter non-clickable + hint; no erroneous IDE open                       |

---

## 3. Tier 1 — Quick wins

**Target effort:** ~1–2 hours total  
**When:** Next implementation passes on this panel

### 3.1 Partial expand icon (B)

**Problem:** Expand/collapse button is binary. When 2 of 7 files are expanded, the
control looks fully collapsed.

**Solution:**

- Track `expandedPaths.size` vs `changeCount`
- Icon states: all collapsed | **indeterminate** (partial) | all expanded
- Tooltip reflects partial state ("2 of 7 expanded")

**Files:** `WorkspaceChangesPane.tsx`

**Acceptance:**

- [ ] Partial expand shows distinct icon (e.g. `UnfoldVertical` + opacity or dedicated indeterminate glyph)
- [ ] Click when partial → expand all (existing behavior) or document toggle-to-collapse-all

---

### 3.2 Click filename → open at line 1 (C)

**Problem:** Only gutter numbers open the IDE; file path label is not interactive.

**Solution:**

- Make `ChangeFileLabel` or row path a button (stop propagation from expand toggle)
- Call `openFileAtLine(path, 1)` with selected IDE
- Skip when `kind === 'deleted'`

**Files:** `WorkspaceChangesPane.tsx`

**Acceptance:**

- [ ] Click path opens file at line 1 in selected IDE
- [ ] Click chevron/row still toggles expand
- [ ] Deleted files: path not clickable or shows same hint as diff

---

### 3.3 Re-detect IDE on dropdown open (5)

**Problem:** Editor list cached 5 minutes in main process; new CLI install needs app restart.

**Solution:**

- On `DropdownMenu` open → `window.api.workspace.listEditors()` (or clear cache IPC)
- Merge result into dropdown; silent fallback if selection missing

**Files:** `external-editors.ts`, `WorkspaceChangesPane.tsx`, optional `workspace:list-editors` cache bust

**Acceptance:**

- [ ] Installing `code` / `cursor` after app start appears in dropdown without full restart

---

## 4. Tier 2 — Daily comfort

### 4.1 Remember expanded files per project (D)

**Problem:** Closing dock collapses all expanded diffs; expand-all must be repeated.

**Solution:**

- `sessionStorage` key: `myagent:changes-expanded:{projectPath}` → JSON array of paths
- Restore on mount; prune paths no longer in `snapshot.changes`
- Do not persist across projects (path-keyed)

**Files:** `WorkspaceChangesPane.tsx`, small helper `changes-expanded-state.ts`

**Acceptance:**

- [ ] Reopen dock → same files still expanded for active project
- [ ] Switch project → independent expanded set
- [ ] Removed files dropped from stored set

---

### 4.2 Virtualized diff preview (7)

**Problem:** Large diffs (lockfiles, generated files) render all `parsedLines` in DOM.

**Solution:**

- When `parsedLines.length > 200` (tunable), window visible rows inside `max-h-64` scroll container
- Keep sticky Old/New/Line header
- No change to parse/cache layer

**Files:** `WorkspaceChangesPane.tsx` or `VirtualizedDiffPreview.tsx`

**Acceptance:**

- [ ] 500+ line diff scrolls smoothly
- [ ] Line numbers and colors unchanged for visible window
- [ ] Gutter click still works for non-deleted files

---

## 5. Tier 3 — Larger investment

### 5.1 Filesystem watch + polling fallback (E)

**Problem:** 20s polling when dock open still lags behind fast agent edits.

**Solution:**

- `chokidar` or Node `fs.watch` on `projectPath` (debounced 500ms)
- Trigger `refreshGitChanges` on change; keep slow poll as fallback
- Ignore `.git/objects` noise; coalesce burst events

**Files:** main process watcher module, `useGitChangesSync.ts`

**Acceptance:**

- [ ] Local `git checkout` / agent `editFile` updates badge within ~1s
- [ ] No duplicate refresh storms during bulk writes

---

### 5.2 Prefetch diff on hover (9)

**Problem:** First expand waits for IPC + parse.

**Solution:**

- `onMouseEnter` row with 300ms debounce → `loadFileDiff` if not cached
- Expand then feels instant when cache warm

**Files:** `WorkspaceChangesPane.tsx`, respect existing concurrency / loading sets

**Acceptance:**

- [ ] Hover 300ms then expand → diff often already loaded
- [ ] No N parallel prefetches without limit (reuse `DIFF_LOAD_CONCURRENCY` or separate cap)

---

## 6. Explicitly out of scope (for now)

| Item                                | Reason                                          |
| ----------------------------------- | ----------------------------------------------- |
| Stage / commit / discard from panel | New feature, not optimization                   |
| Full syntax highlighting in diff    | High effort, low gain vs monospace preview      |
| Per-project default IDE             | Complexity > benefit; panel dropdown sufficient |
| Rewrite diff parser                 | Current unified-diff parser is adequate         |

---

## 7. Suggested implementation order

1. **3.1** Partial expand icon — visible immediately, smallest diff
2. **4.1** Remember expanded — high daily comfort
3. **3.2** Click filename — extends existing open-file path
4. **3.3** Re-detect IDE — polish
5. **4.2** Virtualized diff — when large-repo pain appears
6. **5.1** fs.watch — if polling still feels slow
7. **5.2** Prefetch on hover — optional cherry on top

---

## 8. Testing notes

- **Deleted file:** `git rm --cached <file>` or delete tracked file → `D` badge, expand shows red `-` lines, gutter disabled
- **New file:** untracked → **N** green, full green `+` diff, gutter opens IDE
- **Staged only:** `M ` → `--cached` scope, one `git diff` call
- **Both sides:** `MM` → `git diff HEAD`, one call
- **Expand-all:** 10+ files → verify parallel load + cache hits on second expand-all

---

## 9. Changelog

| Date       | Author      | Note                                            |
| ---------- | ----------- | ----------------------------------------------- |
| 2026-07-15 | composer2.5 | Initial plan: completed work + Tier 1–3 backlog |
