# PLAN-3C-C: Safe Exact Tool Result Cache + Typed Runtime Facts

> **Status: 📋 PLANNING** — Bagian ketiga dari split PLAN-3C. **Setelah MVP 3C-A + 3C-B stabil.**
>
> **Parent:** [phase-3c-token-efficiency-kv-cache.md](./phase-3c-token-efficiency-kv-cache.md)
> **Splits:** [3C-A](./phase-3c-a-compact-tool-result.md) · [3C-B](./phase-3c-b-priority-aware-trimming.md) · [3C-C](./phase-3c-c-safe-cache-typed-facts.md) (this) · [3C-D](./phase-3c-d-provider-kv-telemetry.md)
>
> **Dependency**: 3C-A wajib selesai (raw store + `_tr`). 3C-B sangat dianjurkan agar fact tidak ke-drop terlalu cepat.

---

## Konteks

Setelah compaction (3C-A) dan smart trimming (3C-B) berjalan, masih ada inefisiensi: tool yang sama dengan args yang sama dieksekusi ulang bahkan ketika hasil dipastikan tidak berubah (`readFile` setelah no-write, `searchCode` setelah no-write, `gitShow` dengan ref hash yang sama).

Selain itu, runtime tidak punya **memori fakta** yang typed. `locatedTargets` dan `readRangeHistory` ada, tapi mereka domain-specific (untuk guard) dan tidak punya provenance/invalidation yang ekplisit.

PLAN-3C-C menambahkan:

1. **Exact tool result cache** — skip eksekusi jika hasil pasti tidak berubah, dengan invalidation policy ketat
2. **Typed runtime facts** — pengganti "Semantic KV Cache" yang ambigu di plan lama. Fact-types terbatas, setiap fact wajib punya provenance + invalidation state

---

## Kenapa Tidak Pakai "Semantic Cache"?

Semantic cache bebas (key berbasis "makna") rentan false positive: symbol bisa di-rename/dihapus/dipindah di antara dua call yang "secara semantik mirip". Agent akhirnya membaca atau mengedit lokasi salah.

Solusi: **Typed Runtime Facts** dengan tipe terbatas (5-6 jenis), setiap fact wajib punya `sourceRefs`, `workspaceRev` atau `contentHash`, dan `validity` state. Tidak ada similarity matching — hanya exact key match plus invalidation explicit.

---

## Tujuan

1. Skip eksekusi tool read jika hasil pasti tidak berubah (cache hit aman)
2. Invalidate cache secara ekplisit saat `writeHistory.push()`, commit, atau workspace event lain
3. Sediakan typed fact store untuk: symbol location, read coverage, edit applied, search summary, diagnostic, test result
4. Tidak ada stale data yang bocor ke agent loop

---

## Arsitektur

### Tool Result Cache

```ts
interface ToolResultSnapshot {
  cacheKey: string // e.g., "readFile|path=src/foo.ts|hash=abc123"
  toolName: string
  normalizedArgs: string
  compactResultRef: string // _tr di rawResultStore
  fingerprint: {
    kind: 'content_hash' | 'workspace_rev' | 'ref_hash' | 'ttl_only'
    value: string | number
    expiresAtStep?: number // untuk TTL-based
  }
  createdStep: number
  hitCount: number
}

class ToolResultCache {
  private byKey: Map<string, ToolResultSnapshot> = new Map()
  private byPath: Map<string, Set<string>> = new Map() // path → cacheKeys (untuk invalidation cepat)
  private workspaceRevAtSnapshot: Map<string, number> = new Map()

  lookup(key: string, currentFingerprint): ToolResultSnapshot | null
  put(snapshot: ToolResultSnapshot): void
  invalidatePath(path: string): number // returns count invalidated
  invalidateWorkspace(): number
  invalidateRefs(refs: string[]): number
}
```

### Typed Runtime Facts

Tipe terbatas (5-6 jenis). Penambahan tipe baru wajib via PR review tersendiri.

```ts
type FactKind =
  | 'symbol_location' // symbol → path:line
  | 'read_coverage' // path → list of {startLine, endLine, contentHash}
  | 'edit_applied' // path, beforeHash, afterHash, step
  | 'search_summary' // pattern, scope, matchedFiles, workspaceRev
  | 'diagnostic' // path, message, severity, source
  | 'test_result' // testId, status, runStep

interface RuntimeFact<K extends FactKind = FactKind, V = unknown> {
  key: string
  kind: K
  value: V
  confidence: 'low' | 'medium' | 'high'
  sourceRefs: string[] // ke _tr di rawResultStore
  createdStep: number
  invalidatedStep?: number
  workspaceRevAtCreation?: number
  contentHashAtCreation?: string
  ttlSteps?: number // optional, default tanpa TTL
}

class RuntimeFactStore {
  private byKey: Map<string, RuntimeFact> = new Map()
  private byKind: Map<FactKind, Set<string>> = new Map()

  put(fact: RuntimeFact): void
  get<K extends FactKind>(kind: K, key: string): RuntimeFact<K> | null
  list<K extends FactKind>(kind: K): RuntimeFact<K>[]
  invalidateByPath(path: string): number
  invalidateByKind(kind: FactKind): number
  isValid(fact: RuntimeFact): boolean // cek workspaceRev/contentHash/TTL
}
```

---

## Workspace Revision Counter

Setiap operasi write incrementkan counter monotonic di context:

```ts
// Di runtime/context.ts (tambahan):
workspaceRev: number // monotonic, starts at 0
```

Trigger increment:

- `writeHistory.push()` di tool-dispatch (createFile, editFile, patchFile, moveFile, deleteFile, gitAdd, gitCommit)
- `terminal_exec` dengan command yang detect sebagai write (heuristic terbatas; default true untuk safety kecuali whitelist `ls`, `cat`, `git status`, dll.)

Counter reset di awal run baru.

---

## Per-Tool Cache Policy

| Tool                                                                                   | Fingerprint kind                                      | Cache eligibility                       | Invalidation trigger                                            |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------- | --------------------------------------------------------------- |
| `readFile`, `readFileLines`                                                            | `content_hash` (mtime+size cepat)                     | Cache                                   | `writeHistory.push(path)` invalidate cache entry untuk path itu |
| `grepFile`                                                                             | `content_hash` per file                               | Cache                                   | Same as readFile                                                |
| `searchCode`                                                                           | `workspace_rev + pattern_norm`                        | Cache                                   | Any write → invalidate semua searchCode entries                 |
| `listFiles`                                                                            | `workspace_rev + dir + purpose`                       | Cache                                   | Any write → invalidate                                          |
| `getFileOutline`                                                                       | `content_hash`                                        | Cache                                   | `writeHistory.push(path)`                                       |
| `getProjectTree`                                                                       | `workspace_rev + dir + depth + include_files`         | Cache                                   | Any write → invalidate                                          |
| `gitStatus`                                                                            | `ttl_only` (5s)                                       | Cache short                             | Any write atau TTL                                              |
| `gitDiff (patch/stat/name-status)`                                                     | `ttl_only` (5s untuk unstaged); `ref_hash` untuk head | Cache                                   | Any write OR commit OR TTL                                      |
| `gitLog`                                                                               | `HEAD_hash`                                           | Cache                                   | `gitCommit`                                                     |
| `gitBranch`                                                                            | `ttl_only` (30s)                                      | Cache short                             | Branch op atau TTL                                              |
| `gitRemote`                                                                            | `ttl_only` (full run)                                 | Cache                                   | Never (rare change)                                             |
| `gitShow` (specific ref hash)                                                          | `ref_hash`                                            | Cache (immutable)                       | Never                                                           |
| `gitShow HEAD/branch`                                                                  | Resolve to commit hash first                          | Cache                                   | `gitCommit`                                                     |
| `gitCompare` (ref-ref hash)                                                            | `ref_hash + ref_hash`                                 | Cache                                   | Never                                                           |
| `createFile`, `editFile`, `patchFile`, `moveFile`, `deleteFile`, `gitAdd`, `gitCommit` | n/a                                                   | **NEVER CACHE**                         | Trigger invalidation                                            |
| `terminal_exec`                                                                        | n/a                                                   | **NEVER CACHE** (side effect default)   | Trigger workspace invalidation                                  |
| `terminal_read_output`                                                                 | `ttl_only` (1s)                                       | Cache short                             | Terminal exec/input                                             |
| `terminal_list_sessions`                                                               | `ttl_only` (2s)                                       | Cache short                             | New session                                                     |
| `terminal_send_input`                                                                  | n/a                                                   | **NEVER CACHE**                         | Trigger output invalidation                                     |
| `terminal_read_session_history`                                                        | exact args (historical)                               | Cache full run                          | Never (DB-backed historical)                                    |
| `webResearch`, `webFetch`                                                              | Skip — internal cache sudah ada                       | Bypass 3C-C cache                       | n/a                                                             |
| `reexamine_image`                                                                      | n/a                                                   | **NEVER CACHE** (LLM non-deterministic) | n/a                                                             |
| `context7_*`                                                                           | exact args + TTL 5 min                                | Cache short                             | TTL only (MCP session expires)                                  |

---

## Per-Fact-Kind Policy

### `symbol_location`

```ts
key: `symbol_location|${symbolName}|${path}`
value: { path, line, column, kind: 'function'|'class'|'interface'|... }
sourceRefs: [_tr_dari_grepFile_atau_getFileOutline]
contentHashAtCreation: content_hash_of_file
```

Invalidate: saat `writeHistory.push(path)`.

### `read_coverage`

```ts
key: `read_coverage|${path}`
value: {
  ranges: [{ startLine, endLine, contentHash }]
}
sourceRefs: [_tr_dari_readFileLines]
```

Invalidate: saat `writeHistory.push(path)`.

### `edit_applied`

```ts
key: `edit_applied|${path}|${step}`
value: {
  ;(path, operation, beforeHash, afterHash, step, success)
}
sourceRefs: [_tr_dari_write_tool]
```

Invalidate: never (history fakta).

### `search_summary`

```ts
key: `search_summary|${pattern_norm}|${dir_norm}`
value: {
  ;(matchedFiles, count, scopeIntent, resultIntent)
}
sourceRefs: [_tr_dari_searchCode]
workspaceRevAtCreation: rev
```

Invalidate: saat workspaceRev berubah.

### `diagnostic`

```ts
key: `diagnostic|${path}|${line}|${message_hash}`
value: { path, line, message, severity, source: 'lint'|'typecheck'|'test' }
```

Invalidate: saat `writeHistory.push(path)` atau saat write berhasil resolve diagnostic.

### `test_result`

```ts
key: `test_result|${testId}`
value: { testId, status, durationMs, runStep, error? }
```

Invalidate: saat write ke file source related (best effort) atau saat test ulang.

---

## Acceptance Criteria

### Cache

1. **Read after no-write**: `readFile path A` → execute. Next `readFile path A` (sama args) tanpa write → cache hit, no fs read.
2. **Read after write**: setelah `writeHistory.push(A)`, cache entry untuk `readFile A` invalid. Next call execute lagi.
3. **searchCode after no-write**: 2x call dengan args sama → hit kedua.
4. **searchCode after any write**: invalidasi total — workspaceRev mismatch.
5. **gitShow ref hash**: 2x call → hit kedua. Permanent valid (immutable ref).
6. **gitShow HEAD**: resolve ke commit hash sebelum cache. Setelah commit, invalidate.
7. **gitStatus TTL**: 2x call jarak >5s → miss kedua.
8. **Side-effect tools**: tidak pernah cache hit, log line `[cache] toolName never-cacheable`.
9. **`stalePreventionCount`** naik saat invalidation di-trigger sebelum cache hit.
10. **Cache hit telemetry**: `runtimeToolEfficiency.exactCacheHits/Misses` ter-track terpisah dari `provider.prompt.cache.*` (3C-D).

### Facts

11. **`symbol_location` fact**: dibuat saat `getFileOutline` atau `grepFile` dengan pattern definition.
12. **Fact invalidation**: setelah `writeHistory.push(path)`, fact `symbol_location` dengan `path` itu jadi `invalidatedStep === currentStep`.
13. **Fact lookup**: model bisa dapat hint via system prompt builder (post-implementation) tanpa harus jalankan tool lagi.
14. **Provenance**: tiap fact punya `sourceRefs.length ≥ 1`, dan `rawResultStore.get(sourceRefs[0])` valid.
15. **`factsCreated`/`factsInvalidated`** counter benar.

---

## Non-Goals (untuk 3C-C)

- Tidak ada semantic similarity matching
- Tidak ada cross-run cache persistence (lifetime satu run agent)
- Tidak ada LLM-based fact extraction (deterministic only — dari structural compact result)
- Tidak override compactor — fact extraction terpisah dari compaction
- Tidak ubah `tool-governor.ts` decision pipeline secara invasif — cache lookup adalah short-circuit di tool-dispatch, sebelum sampai ke tool-governor

---

## Dependency

- **3C-A wajib selesai**: butuh `_tr` di compact result + `rawResultStore` untuk source refs
- **3C-B sangat dianjurkan**: facts harus masuk Tier 1-2 supaya tidak ke-drop terlalu cepat
- `runtime/context.ts`: tambah `workspaceRev`, `toolResultCache`, `runtimeFacts`
- `execution/tool-dispatch.ts`: cache lookup early, invalidation hook setelah write success
- `governor/tool-governor.ts`: extend metrics dengan cache hit/miss counters terpisah dari provider cache
- `services/system-prompt-service.ts`: opsional inject facts ke system prompt (di-tunda sampai facts terbukti reliable)

---

## File yang Diubah

| File                                        | Perubahan                                                                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main/agent/cache/` (folder baru)       | `tool-result-cache.ts`, `runtime-fact-store.ts`, `fingerprint.ts`, `cache-types.ts`, `index.ts`                                                                 |
| `src/main/agent/runtime/context.ts`         | Tambah `workspaceRev: number`, `toolResultCache: ToolResultCache`, `runtimeFacts: RuntimeFactStore`                                                             |
| `src/main/agent/execution/tool-dispatch.ts` | Cache lookup early (sebelum execute), `workspaceRev++` di write success, fact extraction hook                                                                   |
| `src/main/agent/governor/tool-governor.ts`  | Extend metrics dengan `exactCacheHits`, `exactCacheMisses`, `cacheInvalidations`, `stalePreventionCount`, `factsCreated`, `factsInvalidated`, `factsReferenced` |

---

## Workflow Cache Lookup

```text
Incoming tool call
  → Normalize args
  → Build cacheKey
  → cache.lookup(key, currentFingerprint)
    ├─ HIT (fingerprint match):
    │    → metrics.exactCacheHits++
    │    → Return cached compact result (with new _tr untuk audit)
    │    → Skip execution
    │    → Log: [cache] hit tool=X key=Y saved_tokens=Z
    │
    └─ MISS:
         → metrics.exactCacheMisses++
         → Execute tool normally
         → Compact (3C-A)
         → cache.put(snapshot)
         → Extract facts (jika applicable)
         → Return compact result
```

---

## Workflow Invalidation

```text
Write success (createFile/editFile/patchFile/moveFile/deleteFile)
  → writeHistory.push({path, ...})
  → context.workspaceRev++
  → cache.invalidatePath(path)  → invalidate readFile/readFileLines/grepFile/getFileOutline cache untuk path
  → cache.invalidateWorkspaceScoped() → invalidate searchCode/listFiles/getProjectTree
  → runtimeFacts.invalidateByPath(path)
  → log: [cache-invalidate] path=X invalidated_keys=N facts=M

gitCommit success
  → cache.invalidateRefs(['HEAD'])
  → gitLog cache invalid
  → gitShow HEAD invalid (gitShow specific commit hash tetap valid)

TTL expiry
  → Lazy check saat lookup
  → Jika expiresAtStep < currentStep: miss + remove entry
```

---

## Telemetry (extend dari 3C-A)

```ts
interface RuntimeToolEfficiencyMetrics {
  // Dari 3C-A
  compactionCount: number
  rawTokensSaved: number
  compactionRatioByTool: Record<string, ...>

  // Dari 3C-C
  exactCacheHits: number
  exactCacheMisses: number
  cacheInvalidations: number
  stalePreventionCount: number
  duplicateExecutionSkipped: number  // existing dari guard

  // Facts
  factsCreated: number
  factsInvalidated: number
  factsReferenced: number  // berapa kali fact di-baca via getter
  factsByKind: Record<FactKind, number>
}
```

**Strict separation**: jangan mix dengan `provider.prompt.cache.*` di 3C-D. Test wajib: ada test yang assert kedua namespace tidak overlap.

---

## Rollback Strategy

Feature flag terpisah:

- `TOOL_RESULT_CACHE_ENABLED` (default `false` saat first ship, gradual rollout)
- `RUNTIME_FACTS_ENABLED` (default `false` saat first ship)

Rollback criteria:

- Cache hit return stale result terdeteksi → emergency off `TOOL_RESULT_CACHE_ENABLED`
- Fact lookup return wrong location → emergency off `RUNTIME_FACTS_ENABLED`
- Cache memory grows >100MB per run → tune LRU cap
- Token usage NAIK over baseline → investigate, mungkin invalidation bug

---

## Risiko & Mitigasi

| Risiko                                          | Severity     | Mitigasi                                                                                                                                                                             |
| ----------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stale data (file edited external)               | **Critical** | MVP: cache lifetime per-run only, reset di run baru. Tidak cache cross-run. `content_hash` pakai mtime+size yang murah tapi tetap kena race dengan external edit dalam jangka detik. |
| Workspace revision counter race                 | Low          | Counter monotonic, single-threaded di main process.                                                                                                                                  |
| Fact key collision                              | Very Low     | Include kind in key + structural identifiers.                                                                                                                                        |
| Invalidation bug → cache returns invalid        | High         | Test khusus per invalidation trigger; logging detail; per-tool kill switch via setting.                                                                                              |
| Symbol_location pointing ke deleted symbol      | Medium       | Saat fact accessed, validate via `rawResultStore` lookup; jika invalid → return null                                                                                                 |
| Compact result without raw → cache useless      | Medium       | 3C-A wajib selesai. Cache snapshot stores `compactResultRef` ke `_tr`.                                                                                                               |
| Performance overhead invalidation O(n) per path | Medium       | `byPath: Map<path, Set<key>>` untuk O(1) lookup keys untuk invalidation                                                                                                              |
| Cache size grows unbounded                      | Medium       | LRU cap (default 200 entries); evict oldest saat full                                                                                                                                |
| Fact ttl expiry race                            | Low          | Lazy check saat lookup, bukan setInterval                                                                                                                                            |
| Provider cache metric tercampur                 | High         | Strict namespace separation; lint rule jika perlu; review wajib pisahkan namespace                                                                                                   |

---

## Verifikasi

1. `bun run typecheck`
2. `bun run build`
3. Unit test `agent/cache/__tests__/tool-result-cache.test.ts`:
   - Hit miss per fingerprint kind
   - Invalidation by path
   - Invalidation by workspaceRev change
   - TTL expiry
   - LRU eviction
   - Never-cache tools tidak masuk cache
4. Unit test `agent/cache/__tests__/runtime-fact-store.test.ts`:
   - Put/get per kind
   - Invalidate by path
   - Validity check after workspaceRev change
   - sourceRefs validation
5. Integration test:
   - Run agent task realistic, observe `exactCacheHits` > 0
   - Tool write followed by tool read → cache miss (no stale)
6. Manual test smoke:
   - "Find PROCESSING_TIMEOUT in src" 2x → cache hit kedua
   - Edit file → search ulang → cache miss
7. Toggle off flag → behavior identik 3C-B (compaction tetap jalan, cache tidak)

---

## Roadmap Setelah 3C-C

- **Facts injection ke system prompt** (sebagai hint untuk model) — di-tunda sampai facts terbukti reliable
- **Phase 4 orchestration** — planner bisa leverage cache dan facts untuk skip discovery yang tidak perlu
- **Cross-run cache persistence** ke SQLite — di-tunda; perlu invalidation berbasis git revision dan file mtime cross-run
