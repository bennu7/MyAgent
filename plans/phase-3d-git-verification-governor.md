# PLAN: Git Verification Governor

> **Status: ✅ DONE** — Commit `318c5b3` (21 Jun 2026). Implementasi via tool exposure + system prompt, bukan separate governor file.

Dokumen ini mencatat rencana lanjutan untuk verifikasi perubahan berbasis Git
setelah task edit/refactor, dengan fokus menjaga efisiensi tool calls dan token.

---

## Tujuan

Menambahkan verifikasi perubahan yang:

- hanya aktif untuk task yang memang butuh validasi hasil edit,
- scoped ke file yang benar-benar disentuh,
- memakai output Git yang murah dulu,
- tidak memicu loop tambahan atau context bloat.

---

## Non-Goals

Plan ini tidak bertujuan untuk:

- menjalankan `git status` / `git diff` setelah setiap write,
- membaca full patch seluruh repo sebagai default,
- memverifikasi task kecil satu-file edit secara agresif,
- fallback ke `terminal_exec git ...`.

---

## Core Design

### 1. Verification governor, bukan automation buta ✅

Runtime memutuskan kapan verifikasi perlu jalan. Verifikasi bukan default
setelah setiap edit. → `requiresWorkspaceMutation()` + `hasReadOnlyGitIntent()`

### 2. Trigger terbatas ✅

Verifikasi otomatis hanya boleh aktif bila salah satu kondisi terpenuhi:

- ✅ `taskType === 'large_refactor'` → `requiresWorkspaceMutation(taskType)` di `tools-resolver.ts`
- ✅ prompt mengandung intent verifikasi (`pastikan`, `verify`, `cek hasil`, `sesuai`) → `hasReadOnlyGitIntent()`
- ✅ ada beberapa file sukses di `writeHistory` → tracked di `context.ts`
- ✅ user secara eksplisit meminta review/compare perubahan → `hasReadOnlyGitIntent()`

### 3. Jalankan sekali di akhir batch write

Flow yang diinginkan:

```text
discover -> inspect -> apply writes -> verify once -> synthesize
```

Bukan:

```text
write -> verify -> write -> verify -> write -> verify
```

### 4. Scope ketat ✅

Semua verifikasi dibatasi ke union file/path dari `writeHistory` yang sukses.
Jangan review seluruh repo kecuali user memang meminta full repository review.
→ `writeHistory` di `context.ts`, system prompt guidance untuk scope restriction.

### 5. Cheap-first verification ✅

Urutan default (via system prompt guidance di `system-prompt-service.ts`):

1. ✅ `gitStatus(pathsTouched)`
2. ✅ `gitDiff({ scope: "head", format: "name-status", paths: pathsTouched })`
3. ✅ `gitDiff({ scope: "head", format: "stat", paths: pathsTouched })`
4. ✅ `gitCompare(...)` hanya bila baseline jelas atau user meminta compare
5. full patch diff hanya bila benar-benar diperlukan

### 6. Budget-aware gate ✅

Verifikasi harus diskip jika:

- ✅ sisa tool budget tipis → `total_tool_limit` stoppedReason di finalizer
- ✅ run mendekati `total_tool_limit` → tracked di context
- jumlah file touched terlalu besar → via system prompt guidance
- baseline compare tidak jelas → via system prompt guidance

### 7. Summary, bukan raw patch 🟡

Hasil verifikasi harus diringkas ke kontrak kecil:

```ts
// ❌ VerificationSummary type tidak diimplementasikan sebagai formal type
// ✅ Model menghasilkan summary sendiri berdasarkan system prompt guidance
interface VerificationSummary {
  verified: boolean
  paths: string[]
  diffMode: 'name-status' | 'stat' | 'compare'
  changedFiles: string[]
  notes: string[]
}
```

Model/finalizer menerima summary pendek — via system prompt, bukan typed contract.

---

## MVP yang Disarankan

Versi pertama cukup:

- aktif hanya untuk `large_refactor` atau prompt verifikasi,
- jalan sekali sebelum final answer,
- memakai:
  - `gitStatus(pathsTouched)`
  - `gitDiff({ scope: "head", format: "name-status", paths: pathsTouched })`
- output diringkas ke `VerificationSummary`,
- skip otomatis bila budget rendah.

---

## Integrasi yang Disarankan

- `src/main/agent/runtime/context.ts`
  - tambah state verifikasi run-local
- `src/main/agent/execution/tool-dispatch.ts`
  - catat touched paths yang sukses
- `src/main/agent/execution/step-executor.ts`
  - hook verifikasi sebelum final synthesis
- `src/main/agent/governor/`
  - tambah `verification-governor.ts`

---

## Guardrails

- jangan auto-verify setelah tiap file,
- jangan default ke full patch diff,
- jangan verifikasi seluruh repo,
- jangan menambah satu putaran LLM baru kalau summary lokal sudah cukup,
- jangan fallback ke `terminal_exec` untuk operasi Git yang sudah punya tool
  native.
