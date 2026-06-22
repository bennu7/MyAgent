# PLAN-3C-A: Compact Tool Result (Deterministic Per-Tool)

> **Status: 📋 PLANNING** — Bagian pertama dari split PLAN-3C. **MVP priority #1** (paralel dengan 3C-B).
>
> **Parent:** [phase-3c-token-efficiency-kv-cache.md](./phase-3c-token-efficiency-kv-cache.md)
> **Splits:** [3C-A](./phase-3c-a-compact-tool-result.md) (this) · [3C-B](./phase-3c-b-priority-aware-trimming.md) · [3C-C](./phase-3c-c-safe-cache-typed-facts.md) · [3C-D](./phase-3c-d-provider-kv-telemetry.md)

---

## Konteks

Hasil tool besar (`searchCode`, `terminal_exec`, `gitDiff`, `readFile`, `webResearch`) saat ini di-`JSON.stringify` dan langsung di-push ke `context.messages` di `step-executor.ts:132-136`. Trimming hanya terjadi di `pruneOlderToolResults()` (char-cap 1000) — itu pun setelah masuk context. Tidak ada **per-tool deterministic compactor** yang meringkas hasil **sebelum** masuk message history.

Konsekuensi: setiap step membawa hasil tool besar mentah ke context window, dan trimming hanya menyembunyikan masalah setelah token habis. PLAN-3C-A mengubah pendekatan: hasil tool punya **dua representasi** sejak awal — raw (audit, disimpan terpisah) dan compact (yang masuk ke model).

---

## Tujuan

Membangun lapisan compaction deterministic per-tool yang:

- Mengurangi token tiap tool result besar minimal **60%** sebelum masuk context
- Tetap mempertahankan field structural yang dipakai guard (`startLine`, `endLine`, `matchedFiles`, `path`, dll.)
- Menyimpan raw result di store terpisah untuk lookup audit/debug
- Tidak memerlukan LLM call tambahan (formatter deterministic)

---

## Prinsip Desain

### 1. Deterministic, bukan LLM-based

Compactor adalah formatter biasa — input `rawResult`, output `CompactToolResult`. Tidak ada panggilan model untuk meringkas (mahal, latency tinggi, non-deterministic). Untuk output terstruktur seperti `searchCode`/`gitDiff`, formatter cukup ambil field penting.

### 2. Raw tetap tersedia

Raw result disimpan di `rawResultStore: Map<string, RawResultEntry>` di context. Setiap compact result memiliki `_tr` (result reference) sebagai pointer internal. Raw ini dipakai oleh:

- Guard yang butuh full data (saat ini langsung dari result variable di tool-dispatch)
- Audit/debug di developer tools
- Phase 3C-C (cache key by content hash)
- Phase 3C-D (provenance untuk facts)

### 3. Result reference hanya internal

`_tr` bukan pengganti context untuk model — model tetap menerima `summary` + `facts` di compact result. `_tr` hanya untuk runtime lookup dan tidak boleh muncul di system prompt sebagai instruksi "panggil tr_xxx".

### 4. Field structural dipertahankan

Compact result tetap berisi field yang dipakai oleh guard di `tool-governor.ts` dan `tool-hygiene.ts` (path, startLine, endLine, pattern, matchedFiles, dll.). Hilangkan hanya bagian besar seperti `content` body, full match snippets, atau full patch.

---

## Arsitektur

### Modul baru

```
src/main/agent/compaction/
├── compact-types.ts        # CompactToolResult, RawResultEntry, CompactionResult
├── raw-result-store.ts     # RawResultStore class (Map + LRU cap)
├── compact-tool-result.ts  # Per-tool formatters + dispatcher
└── index.ts                # Public exports
```

### Data shape

```ts
interface CompactToolResult {
  /** Internal result reference (e.g., "tr_a3f7"). Not sent as placeholder to model. */
  _tr: string

  /** Tool that produced this result. */
  toolName: string

  /** Short human-readable summary of what the tool found/did. */
  summary: string

  /** Optional bullet facts about the result (top files, key matches, etc.). */
  facts?: string[]

  /** Structural fields that guards rely on (path, range, pattern, matchedFiles). */
  structural: Record<string, unknown>

  /** Optional recommendation for the model on what to do next. */
  recommendedNextAction?: string

  /** True if raw output was omitted from this compact view. */
  omittedRawOutput: boolean

  /** Token estimates for telemetry. */
  rawTokenEstimate: number
  compactTokenEstimate: number
}

interface RawResultEntry {
  tr: string
  toolName: string
  normalizedArgs: string
  rawResult: unknown
  rawBytes: number
  step: number
  /** Reserved for Phase 3C-C cache key. */
  contentHash?: string
  /** Reserved for Phase 3C-C invalidation. */
  workspaceRev?: number
}
```

### Integration point

Hook di `tool-dispatch.ts` di sekitar pembentukan `resultForContext` (line ~1308). Bukan di `step-executor.ts:132-136` (terlalu jauh dari tempat raw masih segar dan args masih ada).

Alur baru:

```text
toolRegistry.execute(...)        // hasil raw
  → rawResultStore.put(...)      // simpan raw + assign _tr
  → compactor.format(rawResult)  // formatter per-tool
  → resultForContext = compact   // yang dikirim ke model
  → push to context.messages
```

---

## Per-Tool Compaction Strategy (MVP scope)

MVP fokus pada **5 tool dengan output paling besar**. Tool lain pakai passthrough (raw langsung jadi compact dengan minor trim).

### Tool besar yang wajib di-compact

| Tool              | Raw shape                                                                                    | Compact strategy                                                                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `searchCode`      | `{ files: string[], pattern, count, resultIntent, guidance }`                                | Keep `count`, `pattern`. Top 8 file paths (dari relevance heuristic). Truncate file list jika >8 dengan `...and N more`. `structural.matchedFiles` tetap full untuk guard.       |
| `grepFile`        | `{ matches: [{line, content, is_match}], count, totalMatchCount, truncated, pattern, path }` | Keep `count`, `pattern`, `path`, `truncated`. Top 5 matches dengan snippet pendek (max 100 char per line). `structural.matchedLines` tetap full untuk guard.                     |
| `readFileLines`   | `{ content (line-numbered), path, startLine, endLine, totalLines, requestedLines, clamped }` | Jika `endLine - startLine ≤ 40`: passthrough. Jika >40 dan ≤200: keep first 20 + last 15 lines + `[...N lines omitted, raw saved at _tr...]`. `structural` keep range + clamped. |
| `gitDiff (patch)` | `{ diff: string (potentially 50KB), format, scope, paths, truncated? }`                      | Jika `format === 'patch'` dan size >5KB: auto generate stat-summary dari diff + file list + tail 60 lines. Jika `format` lain: passthrough.                                      |
| `terminal_exec`   | `{ exitCode, output, stdout, stderr, duration, sessionId, commandId }`                       | Keep `exitCode`, `duration`. Output: extract error lines, warning count, tail 30 lines. Hide full stdout.                                                                        |

### Tool yang passthrough

- `getFileOutline` — sudah compact
- `gitStatus`, `gitLog`, `gitBranch`, `gitRemote` — sudah small
- `gitDiff (stat/name-status)` — sudah native compact
- `listFiles` — bounded by directory, jarang besar
- `getProjectTree` — sudah depth-capped (4 default, max 8)
- `webResearch`, `webFetch` — sudah punya excerpt/facts struct internal
- `terminal_read_output`, `terminal_list_sessions` — sudah bounded
- `context7_*` — bounded by tokens param
- Tool write (`createFile`, `editFile`, dll.) — output sudah kecil (success/path)

### Tool yang TIDAK di-compact

- `reexamine_image` — Q&A pendek, biarkan as-is
- `gitAdd`, `gitCommit` — output kecil

---

## Threshold dan Heuristic

```ts
const COMPACT_THRESHOLD_CHARS = 1500 // skip compact jika raw <1500 char
const SEARCH_CODE_MAX_FILES_IN_SUMMARY = 8
const GREP_FILE_MAX_MATCHES_IN_SUMMARY = 5
const READ_LINES_PASSTHROUGH_LIMIT = 40 // ≤40 lines: passthrough
const READ_LINES_HEAD_LINES = 20
const READ_LINES_TAIL_LINES = 15
const GIT_DIFF_PASSTHROUGH_CHARS = 5000
const GIT_DIFF_TAIL_LINES = 60
const TERMINAL_TAIL_LINES = 30
const TERMINAL_OUTPUT_PASSTHROUGH_CHARS = 2000
```

Konstanta ini di-export untuk testing dan future tuning.

---

## Telemetry

Extend `ToolGovernorMetrics` di `governor/tool-governor.ts`:

```ts
interface ToolGovernorMetrics {
  // ... existing fields
  compactionCount: number // berapa kali compactor benar-benar memotong
  compactionPassthroughCount: number // skip karena raw sudah kecil
  rawTokensBeforeCompaction: number // total estimasi token raw
  compactTokensAfterCompaction: number // total estimasi token compact
  rawTokensSaved: number // = raw - compact
  compactionRatioByTool: Record<string, { rawTokens: number; compactTokens: number; count: number }>
}
```

Log line per compaction:

```text
[compact] tool=searchCode raw=4823→compact=412 saved=4411 tokens tr=tr_a3f7
```

---

## Acceptance Criteria

1. **searchCode** dengan ≥10 file match → compact ≤500 char; raw lookup via `_tr` returns full files list
2. **terminal_exec** dengan output ≥10KB → compact ≤1KB; structured (exit code, duration, error count, warning count, tail 30 lines)
3. **gitDiff patch** ≥10KB → compact = stat-style summary + file list + tail 60 lines
4. **readFileLines** range 1-180 → compact = head 20 + tail 15 + `[omitted 145 lines, raw at _tr_xxx]`
5. **grepFile** dengan 30 matches → compact = top 5 matches + `[25 more matches in raw]`
6. **Compaction ratio** rata-rata ≥0.6 untuk run dengan ≥5 tool besar
7. **Guard regression**: `readRangeHistory`, `searchHistory`, `writeHistory` tetap akurat (tracking ambil dari raw, bukan compact)
8. **Raw lookup**: `rawResultStore.get(_tr)` selalu returns entry valid dalam satu run
9. **Feature flag** `COMPACT_TOOL_RESULTS_ENABLED=false` → behavior identik pre-3C-A (passthrough semua)
10. **Tool dengan output kecil** (di bawah `COMPACT_THRESHOLD_CHARS`) → tidak di-compact (passthrough), counter `compactionPassthroughCount` naik

---

## Non-Goals (untuk 3C-A)

- Tidak implementasi cache lookup (itu 3C-C)
- Tidak implementasi typed runtime facts (itu 3C-C)
- Tidak ubah `pruneOlderToolResults` (itu 3C-B)
- Tidak pakai LLM untuk meringkas
- Tidak compact write/side-effect tools (cuma format output success/fail)
- Tidak persist `rawResultStore` cross-run
- Tidak ubah signature tool handler di `tools/`

---

## Dependency

- `services/token-manager.ts:23` — `estimateTokens()` untuk metrik raw vs compact
- `governor/tool-governor.ts:40` — `ToolGovernorMetrics` extension
- `runtime/context.ts:88` — `lastToolResultsForFallback` masih dipakai (tidak diganti); raw store baru terpisah
- `execution/tool-dispatch.ts:1308` — hook integration point
- `providers/agentrouter-sanitize.ts:140` — pattern char-cap (referensi, tidak diganti)

---

## File yang Diubah

| File                                                      | Perubahan                                                             |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| `src/main/agent/compaction/compact-types.ts` (baru)       | Definisikan `CompactToolResult`, `RawResultEntry`, `CompactionResult` |
| `src/main/agent/compaction/raw-result-store.ts` (baru)    | Class `RawResultStore` dengan Map + LRU cap                           |
| `src/main/agent/compaction/compact-tool-result.ts` (baru) | Per-tool formatters + `compactToolResult()` dispatcher                |
| `src/main/agent/compaction/index.ts` (baru)               | Barrel export                                                         |
| `src/main/agent/runtime/context.ts`                       | Tambah `rawResultStore` dan inisialisasi                              |
| `src/main/agent/execution/tool-dispatch.ts`               | Hook `compactToolResult()` di sekitar line 1308                       |
| `src/main/agent/governor/tool-governor.ts`                | Extend `ToolGovernorMetrics` dengan compaction counters               |

---

## Rollback Strategy

Feature flag `COMPACT_TOOL_RESULTS_ENABLED`:

- Disimpan di settings (key: `agent.compaction.enabled`, default `true`)
- Cek di tool-dispatch sebelum panggil compactor
- Jika `false`: skip compactor, passthrough raw result ke message seperti behavior pre-3C-A
- Rollback criteria: jika monitoring menunjukkan token usage NAIK >5% over baseline → toggle off via settings UI

---

## Risiko & Mitigasi

| Risiko                                                            | Severity | Mitigasi                                                                                                            |
| ----------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- |
| Compaction menghilangkan field yang dipakai model untuk reasoning | Medium   | Per-tool formatter test dengan fixture realistic; gradual rollout (start dengan searchCode dulu sebelum semua tool) |
| Format token-count salah → metric misleading                      | Low      | Gunakan token-manager untuk estimasi konsisten dengan trimming layer                                                |
| Field structural hilang → guard regression                        | High     | Test integrasi: setelah compaction, panggil ulang tool yang sama, guard harus deteksi redundancy                    |
| `rawResultStore` memory leak                                      | Medium   | LRU cap (default 100 entries per run); reset di awal run baru                                                       |
| `_tr` collision antar run                                         | Low      | UUID v4 atau crypto.randomBytes; reset Map per run                                                                  |
| Compaction lambat → step latency naik                             | Low      | Formatter deterministic, no async; benchmark sebelum merge                                                          |

---

## Verifikasi

1. `bun run typecheck` — pastikan type baru lulus
2. `bun run build` — pastikan no regression
3. Unit test `src/main/agent/compaction/__tests__/compact-tool-result.test.ts`:
   - Fixture untuk masing-masing tool besar
   - Assert compact ≤ raw threshold
   - Assert structural fields preserved
4. Manual test: minta agent jalankan task realistic (e.g., "cari semua pemakaian `useTheme` di src/renderer"). Check log untuk lihat compaction ratio.
5. Toggle off flag → behavior identik pre-3C-A
6. Cek `ToolGovernorMetrics` di end-of-run log: `compactionRatioByTool` muncul dengan data benar

---

## Roadmap Setelah 3C-A

- **3C-B** akan reuse `_tr` di compact result untuk content-hash dedup
- **3C-C** akan reuse `rawResultStore` untuk cache key dan typed facts source refs
- **3C-D** independen, tidak depend ke 3C-A
