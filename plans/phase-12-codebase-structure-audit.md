# PHASE-12: Codebase Structure Audit & Tool Budget Alignment

> **Status:** Planned  
> **Priority:** High  
> **Dependencies:** Phase 3A2 (Tool Governor), Phase 06 (Tool Budget Optimization), PLAN-11 (Large File Refactor Analysis)  
> **Target:** MyAgent memiliki kemampuan audit struktur folder dan file besar yang efisien, dengan budget/quota yang selaras saat "Disable Quota/Budget Limits" aktif  
> **Created:** 16 July 2026, 11:35 WIB  
> **Analyzed by:** composer2.5  
> **Branch konteks:** `feat/tool-call-improvements`  
> **Related:** `ISSUES.md` (ISSUE-043), `plans/11-large-file-refactor-plan.md`, `plans/phase-06-tool-budget-optimization.md`

---

## 1. Executive Summary

Prompt analisis struktur codebase — misalnya _"periksa folder src, ada file gede? rencana refactor seperti apa?"_ — saat ini sering berakhir prematur dengan pesan salah (_"Implementasi yang diminta belum selesai..."_) dan analisis yang tidak lengkap, **meskipun** toggle **Disable Quota/Budget Limits** sudah ON di Settings › Auto-Routing.

Masalah utamanya bukan hanya kuota read yang kecil, melainkan kombinasi:

1. **Salah klasifikasi intent** — kata "refactor" memicu `large_refactor` (task mutasi) padahal user minta rencana read-only.
2. **Toggle disable quota tidak mem-bypass semua limit** — governor read-reserve, per-step cap, dan soft prompt masih aktif.
3. **Tidak ada native tool audit ukuran file** — agent terpaksa `getFileOutline` per file atau improvisasi strategi buruk.

Phase ini menambahkan **senjata audit struktur** (`rankFilesBySize` / `auditProjectFiles`) dan menyelaraskan runtime budget agar power user bisa melakukan codebase analysis yang mendalam tanpa run berhenti di tengah jalan.

**Core philosophy:**

> Audit struktur bukan soal membaca lebih banyak file — soal **satu call untuk ranking**, lalu **sampling terarah** pada kandidat teratas.

---

## 2. Kendala yang Teridentifikasi

### 2.1 Gejala dari sesi nyata

| Gejala                                | Contoh output                                                                                              |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| False incomplete notice               | _"Implementasi yang diminta belum selesai karena run berakhir sebelum ada operasi write yang berhasil..."_ |
| Run berhenti sebelum analisis selesai | Agent hanya membaca sebagian file, lalu force synthesis                                                    |
| Toggle quota OFF tidak membantu       | Settings › Disable Quota/Budget Limits = ON, limit tetap terasa                                            |
| Strategi analisa tidak optimal        | Banyak `readFile` / `getFileOutline` satu-per-satu, bukan ranking dulu                                     |

**Prompt referensi:**

```
periksa pada folder @[src] apakah ada file gede?
jika ada rencana refactor seperti apa sebaiknya?
```

### 2.2 Root cause #1 — Salah klasifikasi intent

File: `src/main/agent/runtime/model-routing.ts`

Prompt yang mengandung kata **"refactor"** diklasifikasikan sebagai `large_refactor` **sebelum** dicek apakah itu permintaan mutasi atau perencanaan.

| Klasifikasi salah | Dampak                                                                         |
| ----------------- | ------------------------------------------------------------------------------ |
| `large_refactor`  | `requiresWorkspaceMutation()` = true                                           |
|                   | Finalizer menempelkan incomplete-write notice walau task read-only             |
|                   | Governor `read_budget_reserved_for_write` aktif setelah ~6–8 search/read calls |
|                   | Governor `reflection_required` memaksa pause baca setelah ~6 calls             |

**Yang seharusnya:** `codebase_analysis` — prompt meminta audit + rekomendasi, bukan edit workspace.

### 2.3 Root cause #2 — `disableQuotaLimits` tidak mem-bypass semua limit

File: `src/main/agent/runtime/preparer.ts` — saat toggle ON:

- `maxSearchQuota` → 9999 ✅
- `MAX_TOTAL_TOOL_CALLS` → 9999 ✅ (`tool-dispatch-budget.ts`)

**Masih aktif walau toggle ON:**

| Limit                                     | Nilai                     | File                         | Dampak audit folder                  |
| ----------------------------------------- | ------------------------- | ---------------------------- | ------------------------------------ |
| `MAX_TOOL_CALLS_PER_STEP`                 | 6                         | `tool-dispatch-constants.ts` | Batch paralel 10 outline → 4 dibuang |
| Governor `read_budget_reserved_for_write` | ~6–8 reads                | `tool-governor.ts`           | Stop baca, suruh write               |
| Governor `reflection_required`            | ~6 reads                  | `tool-governor.ts`           | Defer baca tambahan                  |
| `ARCHITECTURE_SUPPORTING_READ_LIMIT`      | 5 files                   | `architecture-evaluator.ts`  | Cap file pendukung arsitektur        |
| `DUPLICATE_TOOL_CALL_STOP_THRESHOLD`      | 3                         | `tool-dispatch-constants.ts` | Force synthesis                      |
| `maxSteps`                                | 50 (default)              | `helpers.ts`                 | Run berakhir                         |
| System prompt soft limit                  | "maksimal 5 langkah baca" | `system-prompt-service.ts`   | Model berhenti terlalu dini          |

**Catatan:** Deskripsi UI di `RoutingSettings.tsx` menyatakan toggle mem-bypass search/read dan total tool limits, tetapi **tidak** menyebut governor read-reserve atau per-step cap — menimbulkan ekspektasi salah.

### 2.4 Root cause #3 — Tidak ada senjata audit ukuran file

| Tool existing                      | Kekuatan                        | Kelemahan untuk audit ukuran                        |
| ---------------------------------- | ------------------------------- | --------------------------------------------------- |
| `getProjectTree`                   | Struktur rekursif + `filePaths` | Tanpa line count / byte size                        |
| `listFiles`                        | Listing satu level              | Tanpa metadata ukuran                               |
| `getFileOutline`                   | Simbol + `total_lines` per file | **1 call per file** — audit 50 file = 50 calls      |
| `readFile` / `readFileLines`       | Isi lengkap / region            | Boros token untuk file 800+ baris                   |
| `searchCode`                       | Cari pola kode                  | Bukan ranking ukuran                                |
| `terminal_exec` (`find` + `wc -l`) | Efisien di shell                | **Dilarang** system prompt untuk analisa filesystem |

Ironis: audit manual di `plans/11-large-file-refactor-plan.md` memakai `find + wc -l` di terminal, tetapi agent runtime tidak punya setara native tool.

### 2.5 Workflow buruk vs ideal

**Workflow saat ini (buruk):**

```
getProjectTree → listFiles × N → readFile/readFileLines × banyak
→ hit governor @6 reads → force synthesis
→ notice "belum selesai" + analisis tidak lengkap
```

**Workflow ideal (target phase ini):**

```
rankFilesBySize({ directory: "src", top_n: 15 })     ← 1 call
getFileOutline × 3–5 file teratas (paralel, 1 turn)    ← batch
Synthesis: tabel ranking + rekomendasi refactor/file    ← 0 tool tambahan
```

---

## 3. Arsitektur Solusi (3 Tier)

```mermaid
flowchart TD
    A[User: audit folder / file besar] --> B[Tier 1: Quick fixes]
    B --> C[Fix intent classification]
    B --> D[Align disableQuotaLimits]
    B --> E[Analysis playbook system prompt]

    C --> F[Tier 2: Native audit tool]
    D --> F
    E --> F

    F --> G[rankFilesBySize / auditProjectFiles]
    G --> H[1 call = top-N + metadata]

    H --> I[Tier 3: Smart workflow]
    I --> J[Task type large_file_audit]
    I --> K[Governor sampling strategy]
    I --> L[Optional: Codebase Health UI panel]
```

---

## 4. Tier 1 — Quick Wins

**Target effort:** 1–2 PR, ~4–8 jam  
**Tidak butuh tool baru**

### 4.1 Perbaiki klasifikasi intent

**File:** `src/main/agent/runtime/model-routing.ts`

Tambah helper sebelum check `large_refactor`:

- `isRefactorPlanningPrompt()` — deteksi _rencana refactor_, _refactor seperti apa_, _saran refactor_
- `isLargeFileAuditPrompt()` — deteksi _file gede_, _file besar_, _largest file_, _berapa baris_

**Aturan:**

| Prompt pattern                                           | Task type           |
| -------------------------------------------------------- | ------------------- |
| `rencana refactor`, `file gede di src`, `periksa folder` | `codebase_analysis` |
| `refactor ipc.ts jadi 3 router`, `pecah tool-dispatch`   | `large_refactor`    |

**Test:** tambah case di `src/main/agent/__tests__/search-read-quota.test.ts`

```typescript
// Expected
classifyTaskIntent(
  'periksa pada folder src apakah ada file gede? jika ada rencana refactor seperti apa sebaiknya?'
) === 'codebase_analysis'
```

### 4.2 Selaraskan `disableQuotaLimits`

**Files:**

- `src/main/agent/governor/tool-governor.ts` — skip `read_budget_reserved_for_write` + `reflection_required` saat `context.disableQuotaLimits`
- `src/main/agent/governor/architecture-evaluator.ts` — skip / naikkan `ARCHITECTURE_SUPPORTING_READ_LIMIT`
- `src/main/agent/execution/tool-dispatch-budget.ts` — per-step cap 6 → 12 saat disabled
- `src/main/agent/execution/tool-executor.ts` — guard eksplisit `!context.disableQuotaLimits` pada quota check (defense in depth)
- `src/renderer/src/components/settings/RoutingSettings.tsx` — update deskripsi toggle agar akurat

**Governor fix tambahan:** gunakan `requiresWorkspaceMutation(taskType)` — bukan `codebase_analysis` — untuk blok read-reserve. Analysis task tidak boleh disisakan budget untuk write.

### 4.3 Analysis playbook di system prompt

**File:** `src/main/services/system-prompt-service.ts` → `buildResolvedToolGuidance()`

Tambah guidance untuk task audit ukuran (ID + EN):

1. Mulai dari `getProjectTree` / `listFiles` untuk scope
2. Gunakan `getFileOutline` hanya pada kandidat besar — jangan `readFile` penuh file >400 baris
3. Output: tabel ranking + rekomendasi split per file, bukan baca isi penuh
4. (Setelah Tier 2) Wajib mulai dari `rankFilesBySize` jika tersedia

---

## 5. Tier 2 — Senjata Utama: Native Audit Tool

**Target effort:** 1 PR, ~6–10 jam  
**Prioritas inti phase ini**

### 5.1 Tool baru: `rankFilesBySize`

**Lokasi implementasi:**

- `src/main/tools/read/metadata-reader.ts` — handler
- `src/main/tools/filesystem-read-tools.ts` — definisi + register
- `src/main/tools/tool-categories.ts` — kategori `read`

**Kontrak tool (draft):**

```typescript
interface RankFilesBySizeInput {
  directory?: string // default: project root
  extensions?: string[] // default: [".ts", ".tsx", ".js", ".jsx"]
  min_lines?: number // default: 400
  top_n?: number // default: 20, max: 50
  exclude_tests?: boolean // default: true — skip __tests__, *.test.ts
  include_bytes?: boolean // default: true
}

interface RankedFileEntry {
  path: string
  lines: number
  bytes?: number
}

interface RankFilesBySizeResult {
  directory: string
  scanned_files: number
  large_files: RankedFileEntry[]
  threshold_lines: number
  guidance: string
}
```

**Implementasi teknis:**

- Reuse `TREE_IGNORE` dari `metadata-reader.ts` (sama dengan `getProjectTree`)
- Walk rekursif via `readdirSync` + `statSync` (main process, aman)
- Hitung baris: stream read atau `readFileSync` dengan early abort — **bukan** `terminal_exec`
- Sort descending by `lines`, return top N
- Truncate output jika >10KB dengan metadata `truncated`

**Keuntungan:**

| Metrik                          | Sebelum                     | Sesudah         |
| ------------------------------- | --------------------------- | --------------- |
| Tool calls untuk audit 300 file | 50+ (`getFileOutline` each) | **1**           |
| Context tokens hasil            | Besar (banyak outline)      | ~2–5 KB compact |
| Governor pressure               | Tinggi                      | Rendah          |

### 5.2 Alias opsional: `auditProjectFiles`

Bisa menjadi wrapper atau alias dengan `include_outline_summary: true` yang menambahkan hitungan export/function dari parser ringan — **hanya untuk top 5**, bukan semua file.

### 5.3 Tests

- `src/main/tools/__tests__/filesystem-tools.test.ts` — fixture tree dengan file berbagai ukuran
- Verifikasi exclude `node_modules`, `__tests__`, sort order, `min_lines` filter

---

## 6. Tier 3 — Smart Workflow & UX

**Target effort:** 2–3 PR, jangka menengah

### 6.1 Task type baru: `large_file_audit`

**File:** `src/main/agent/runtime/model-routing.ts`

Heuristik tambahan di `classifyTaskIntent()`:

- Kata kunci: `file gede`, `file besar`, `largest file`, `audit struktur`, `berapa baris`
- Kuota: `SEARCH_READ_QUOTA_BY_TASK.large_file_audit = 40` (atau reuse `codebase_analysis` = 75)
- Governor: wajibkan `rankFilesBySize` sebagai first step; blok `readFile` penuh pada file >600 baris kecuali user minta detail

### 6.2 Sampling strategy di governor

Setelah ranking tersedia:

| Tier file          | Aksi wajib                                                   |
| ------------------ | ------------------------------------------------------------ |
| Top 5 by lines     | `getFileOutline`                                             |
| Top 1–2 (opsional) | `readFileLines` region spesifik jika user minta detail       |
| Sisanya            | Rekomendasi refactor dari metadata saja (lines, path domain) |

### 6.3 Compaction hasil audit

Extend `src/main/agent/compaction/compact-tool-result.ts` untuk hasil `rankFilesBySize` dan `getFileOutline` agar tidak membanjiri context window pada follow-up turns.

### 6.4 (Opsional) UI "Codebase Health" panel

Sidebar panel mirip Git Changes:

- Tampilkan top large files per project
- Klik baris → buka di external editor
- Refresh manual / on project open

**Scope:** terpisah dari agent runtime; nice-to-have, bukan blocker P0.

---

## 7. Rencana Implementasi (PR DAG)

| PR   | Tier | Judul                                                | Files utama                                                                                       | Depends    |
| ---- | ---- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------- |
| PR-1 | 1    | Fix intent: refactor-planning → codebase_analysis    | `model-routing.ts`, tests                                                                         | —          |
| PR-2 | 1    | Governor: read-reserve hanya untuk mutation tasks    | `tool-governor.ts`, `tool-capability.ts`, tests                                                   | PR-1       |
| PR-3 | 1    | Extend disableQuotaLimits ke governor + per-step cap | `tool-dispatch-budget.ts`, `tool-executor.ts`, `architecture-evaluator.ts`, `RoutingSettings.tsx` | PR-2       |
| PR-4 | 2    | Add `rankFilesBySize` native tool                    | `metadata-reader.ts`, `filesystem-read-tools.ts`, tests                                           | —          |
| PR-5 | 2    | System prompt + tool guidance for audit workflow     | `system-prompt-service.ts`, `preparer.ts`                                                         | PR-4       |
| PR-6 | 3    | Task type `large_file_audit` + governor sampling     | `model-routing.ts`, `tool-governor.ts`                                                            | PR-4, PR-5 |
| PR-7 | 3    | Compaction for audit tool results                    | `compact-tool-result.ts`, tests                                                                   | PR-4       |
| PR-8 | 3    | Codebase Health UI panel (optional)                  | `src/renderer/src/components/shell/`                                                              | PR-4       |

**Urutan eksekusi disarankan:** PR-1 → PR-2 → PR-3 (quick wins) paralel dengan PR-4 → PR-5 (senjata audit).

---

## 8. File Kunci Terdampak

| Area                    | Path                                                                                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intent classification   | `src/main/agent/runtime/model-routing.ts`                                                                                                               |
| Quota preparer          | `src/main/agent/runtime/preparer.ts`                                                                                                                    |
| Governor                | `src/main/agent/governor/tool-governor.ts`                                                                                                              |
| Architecture evaluator  | `src/main/agent/governor/architecture-evaluator.ts`                                                                                                     |
| Mutation detection      | `src/main/agent/governor/tool-capability.ts`                                                                                                            |
| Per-step / total budget | `src/main/agent/execution/tool-dispatch-budget.ts`                                                                                                      |
| Quota enforcement       | `src/main/agent/execution/tool-executor.ts`                                                                                                             |
| Finalizer notice        | `src/main/agent/runtime/finalizer.ts`                                                                                                                   |
| System prompt           | `src/main/services/system-prompt-service.ts`                                                                                                            |
| Metadata / tree tools   | `src/main/tools/read/metadata-reader.ts`                                                                                                                |
| Tool registry           | `src/main/tools/filesystem-read-tools.ts`                                                                                                               |
| Settings UI             | `src/renderer/src/components/settings/RoutingSettings.tsx`                                                                                              |
| Tests                   | `src/main/agent/__tests__/search-read-quota.test.ts`, `src/main/agent/__tests__/finalizer.test.ts`, `src/main/tools/__tests__/filesystem-tools.test.ts` |

---

## 9. Keputusan Desain Terbuka

Pertanyaan untuk validasi sebelum implementasi:

| #   | Pertanyaan                       | Opsi                                      | Rekomendasi default                        |
| --- | -------------------------------- | ----------------------------------------- | ------------------------------------------ |
| 1   | Metadata ranking                 | Line count saja vs + bytes + export count | Lines + bytes (PR-4); export count di PR-6 |
| 2   | Threshold "file besar"           | 400 / 600 / configurable per prompt       | 400 baris (selaras PLAN-11)                |
| 3   | Exclude test files               | Otomatis skip `__tests__`, `*.test.ts`    | Ya, default `exclude_tests: true`          |
| 4   | Nama tool                        | `rankFilesBySize` vs `auditProjectFiles`  | `rankFilesBySize` (spesifik); alias later  |
| 5   | Per-step cap saat quota disabled | 12 vs 16 vs unlimited                     | 12 (balance context flood)                 |

---

## 10. Kriteria Sukses

### Automated

- [ ] Prompt referensi diklasifikasikan `codebase_analysis`, bukan `large_refactor`
- [ ] Finalizer **tidak** menempelkan incomplete-write notice untuk prompt audit read-only
- [ ] `disableQuotaLimits` mem-bypass governor read-reserve dan per-step cap
- [ ] `rankFilesBySize` mengembalikan top-N dalam 1 call untuk tree 300+ file
- [ ] `bun run typecheck && bun run test` pass

### Manual validation

- [ ] Ulangi prompt: _"periksa folder src, ada file gede? rencana refactor?"_
  - Tidak ada notice _"Implementasi belum selesai..."_
  - Response berisi tabel file terbesar (≥10 entry jika ada)
  - Rekomendasi refactor per file, bukan hanya 1–2 file
- [ ] Toggle Disable Quota ON → audit deep (50+ tool calls) tidak berhenti di governor @6 reads
- [ ] Toggle OFF → audit tetap efisien (≤15 calls berkat `rankFilesBySize`)

---

## 11. Relasi dengan Plan/Issue Lain

| Dokumen                                      | Relasi                                                                                               |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `plans/11-large-file-refactor-plan.md`       | Daftar file besar MyAgent sendiri; metode audit `find+wc` jadi referensi kontrak `rankFilesBySize`   |
| `plans/phase-06-tool-budget-optimization.md` | Phase 06 fokus compression + workflow; Phase 12 melengkapi dengan audit tool + intent fix            |
| `plans/phase-3a2-tool-governor.md`           | Governor read-reserve perlu diselaraskan untuk analysis tasks                                        |
| `ISSUES.md` ISSUE-043                        | False incomplete notice + stop reason labeling — sebagian sudah di-patch, Phase 12 menutup gap audit |

---

## 12. Ringkasan Prioritas

| Prioritas | Item                                        | Impact                                                |
| --------- | ------------------------------------------- | ----------------------------------------------------- |
| **P0**    | Fix klasifikasi refactor-planning           | Hilangkan false notice + governor write-reserve salah |
| **P0**    | Tool `rankFilesBySize`                      | Senjata audit yang benar-benar kurang hari ini        |
| **P1**    | Selaraskan `disableQuotaLimits`             | Toggle jadi trustworthy untuk power user              |
| **P1**    | Analysis playbook + task `large_file_audit` | Model tidak improvisasi strategi buruk                |
| **P2**    | Codebase Health UI panel                    | Nice-to-have                                          |

---

_Last updated: 16 July 2026, 11:35 WIB — composer2.5_
