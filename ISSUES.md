# ISSUES — MyAgent Development Tracking

> Dokumen ini adalah referensi lokal untuk tracking issue dan investigasi teknis yang sedang berjalan. Rencana jangka panjang, spesifikasi fitur, dan status fase pengembangan telah dicatat secara terpusat di [PRD.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/PRD.md) dan [AGENTS.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/AGENTS.md).

---

## ISSUE-041: Fitur Fase 1C (Optimasi) - Sinkronisasi Budget Konteks Fallback & Pelacakan Penggunaan Model

**Status:** 🔲 BELUM DIKERJAKAN (Ditunda untuk dioptimasi nanti)

**Deskripsi & Root Cause:**
Saat model utama mengalami gangguan dan sistem melakukan failover ke model fallback, payload obrolan yang sudah disiapkan untuk model utama (misalnya Model A dengan limit 200k) langsung dikirim ke model fallback (misalnya Model B dengan limit 128k). Hal ini berisiko memicu error _context length exceeded_ dari provider API fallback jika ukuran payload melebihi limit barunya.
Selain itu, database `conversations` saat ini tidak merekam jenis model/provider yang sebenarnya memproses turn tersebut, sehingga UI tidak dapat memantau dan menampilkan metadata model usage/fallback secara transparan.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/agent/agent-runtime.ts`**: Perlu ditambahkan logika penanganan error _reactive-first_ (`isContextExceededError`) di dalam `generateWithFallback`. Jika error terdeteksi, lakukan kompresi/pemotongan payload menggunakan summarizer lalu lakukan _retry_.
- **`src/main/db.ts`**: Migrasi `022_add_model_and_provider_to_conversations` untuk menambahkan kolom `model_id` dan `provider_id` pada tabel `conversations`.
- **`src/main/services/conversation-service.ts`**: Modifikasi `saveMessage` agar menyimpan model dan provider yang sukses memproses pesan.
- **`src/renderer/src/components/chat/MessageActions.tsx` & `useChatHistory.ts`**: Tampilkan model name dan token usage di sebelah bubble chat, serta tag `(Fallback)` jika model pemroses berbeda dengan model aktif di UI.

**Rencana Solusi:**

1. Gunakan pendekatan **Hybrid (Reactive-First + Safety Net)** untuk menangkap error _context limit_ dari fallback provider, memicu kompresi payload secara dinamis, dan melakukan _retry_ satu kali.
2. Tambahkan kolom database dan perbarui service penyimpanan pesan.
3. Tampilkan metadata model usage dan status fallback pada gelembung obrolan asisten di UI.

---

## ISSUE-042: Tool Call Hygiene System - Hasil Test & Analisis

**Status:** ✅ SELESAI (sebagian besar)

**Session ID:** `d6453bfb-b0cf-4ce2-97e2-97c9859cc08c`

**Deskripsi:**
Hasil test dan analisis Tool Call Hygiene System pada session `d6453bfb-b0cf-4ce2-97e2-97c9859cc08c`. Sistem sudah berfungsi dengan baik untuk post-write verification, dedup logic, dan parallel execution. Namun masih ada masalah kecil dengan `listFiles` yang masih dipanggil 1x meskipun `searchCode` sudah mencakup scope yang sama.

**Cara Melihat Log:**

```bash
# Query tool calls untuk session ini
sqlite3 ~/.myagent/data.db "
SELECT tc.tool_name, tc.tool_args, tc.tool_result, tc.duration_ms, tc.step, tc.created_at
FROM tool_calls tc
WHERE tc.conversation_id IN (
  SELECT id FROM conversations WHERE session_id = 'd6453bfb-b0cf-4ce2-97e2-97c9859cc08c'
)
ORDER BY tc.created_at, tc.step
"

# Query user messages untuk session ini
sqlite3 ~/.myagent/data.db "
SELECT id, role, substr(content, 1, 300) as content_preview, created_at
FROM conversations
WHERE session_id = 'd6453bfb-b0cf-4ce2-97e2-97c9859cc08c'
AND role = 'user'
ORDER BY created_at
"

# Query summary statistics
sqlite3 ~/.myagent/data.db "
SELECT
  tc.tool_name,
  COUNT(*) as total_calls,
  SUM(CASE WHEN tc.tool_result LIKE '%blocked%' OR tc.tool_result LIKE '%error%' THEN 1 ELSE 0 END) as blocked_calls
FROM tool_calls tc
WHERE tc.conversation_id IN (
  SELECT id FROM conversations WHERE session_id = 'd6453bfb-b0cf-4ce2-97e2-97c9859cc08c'
)
GROUP BY tc.tool_name
"
```

**Ringkasan Test Cases:**

| No  | Test Case         | User Prompt                                                     | Timestamp | Total Calls | Blocks | Status |
| --- | ----------------- | --------------------------------------------------------------- | --------- | ----------- | ------ | ------ |
| 1   | Bug Investigation | "Temukan dan perbaiki bug di modul autentikasi..."              | 09:11:24  | 7           | 0      | ✅     |
| 2   | TODO Search       | "Cari semua komentar TODO di codebase..."                       | 09:38:39  | 8           | 1      | ✅     |
| 3   | Typo Fix          | "Perbaiki typo di README lalu verifikasi..."                    | 09:45:07  | 5           | 2      | ✅     |
| 4   | Deprecated API    | "Temukan semua kemunculan deprecated_api..."                    | 09:48:29  | 4           | 0      | ⚠️     |
| 5   | Auth Refactor     | "Refactor modul autentikasi pengguna..."                        | 09:51:44  | 12          | 2      | ✅     |
| 6   | Code Quality      | "Analisis semua file TypeScript untuk masalah kualitas kode..." | 09:53:21  | 8           | 0      | ✅     |
| 7   | Hardcoded Values  | "Ganti semua URL API hardcoded dengan environment variable..."  | 09:56:58  | 7           | 0      | ✅     |

**Total Tool Calls:** 51 calls across 7 test cases
**Total Blocks:** 5 blocks (post-write verification & dedup)

**Hasil Hygiene System:**

### 1. Post-write Verification ✅ BERHASIL

Blokir operasi baca (readFile, readFileLines, grepFile) setelah operasi tulis (patchFile, editFile, createFile) pada file yang sama.

**Contoh yang berhasil:**

- Session 09:45:51: `readFileLines` dan `grepFile` diblokir setelah `patchFile` pada README.md
- Session 09:52:45: `readFileLines` diblokir setelah `patchFile` pada jwt.ts

**Kode terkait:**

```typescript
// src/main/agent/agent-tool-dispatch.ts
// Post-write verification check
if (WRITE_TOOL_NAMES.has(past.name) && past.path === targetPath) {
  return { blocked: true, reason: 'post-write verification' }
}
```

### 2. getProjectTree Digunakan ✅ BERHASIL

Agent sudah menggunakan `getProjectTree` daripada memanggil `listFiles` 3x berturut-turut.

**Contoh yang berhasil:**

- Session 09:54:28: Agent memanggil `getProjectTree(directory="src", max_depth=4)` pada Step 1

**Sebelum perbaikan:**

```
Step 1: listFiles("scratch/tool-calls-test") - 2ms
Step 2: listFiles("scratch/tool-calls-test/src") - 0ms
Step 3: listFiles("scratch/tool-calls-test/src/auth") - 0ms
```

**Sesudah perbaikan:**

```
Step 1: getProjectTree("scratch/tool-calls-test/src", max_depth=4) - 15ms
```

### 3. Parallel Execution ✅ BERHASIL

Agent sudah melakukan parallel execution untuk tool calls yang independen.

**Contoh yang berhasil:**

- Session 09:39:16: 4x `grepFile` dipanggil secara parallel pada Step 1
- Session 09:54:28: 3x `searchCode` dipanggil secara parallel pada Step 2
- Session 09:57:41: 3x `grepFile` + 1x `searchCode` dipanggil secara parallel pada Step 1

### 4. Dedup Logic ✅ BERHASIL

Blokir tool calls yang sama dengan argumen yang sama.

**Contoh yang berhasil:**

- Session 09:39:16: `grepFile` diblokir sebagai duplikat pada Step 4 (sama dengan Step 1)

**Kode terkait:**

```typescript
// src/main/agent/agent-tool-dispatch.ts
isDuplicate = context.executedToolCalls.some(
  (past) => past.name === tc.name && past.args === argsString
)
```

**Masalah yang Ditemukan:**

### listFiles Masih Dipanggil 1x (Similar Search Scope Issue)

**Timestamp:** 09:48:51
**Test Case:** Deprecated API (Test Case #4)

**User Prompt:**

```
Temukan semua kemunculan deprecated_api dan ganti dengan new_api.
Pastikan untuk memeriksa semua file yang menggunakan API ini.
```

**Tool Calls yang Terjadi:**

```
Step 1: searchCode({pattern: "deprecated_api", directory: "scratch/tool-calls-test"})
        → Found in 2 files (run-tests.ts, test-scenarios.md) - 15ms

Step 2: grepFile({path: "run-tests.ts", pattern: "deprecated_api"}) - 3ms
        grepFile({path: "test-scenarios.md", pattern: "deprecated_api"}) - 1ms

Step 3: listFiles({directory: "scratch/tool-calls-test/src"}) - 0ms ❌
```

**Masalah:**

- `searchCode` sudah mencari `deprecated_api` di **seluruh direktori** `scratch/tool-calls-test`
- Hasil: hanya ditemukan di **2 file** (run-tests.ts, test-scenarios.md)
- Agent kemudian memanggil `listFiles` untuk explore `src` directory
- Padahal `searchCode` sudah mencakup seluruh direktori (termasuk `src`)

**Root Cause:**
Agent tidak menyadari bahwa `searchCode` dengan `directory: "scratch/tool-calls-test"` sudah mencakup semua file di bawahnya, termasuk `src/`. Agent berpikir perlu explore `src` secara terpisah.

**Impact:**

- 1 tool call sia-sia (listFiles)
- Menambah latency 0ms (cepat tapi tidak perlu)
- Menambah noise dalam tool call history

**Rekomendasi Perbaikan:**

### 1. Tambah Intent-Aware Search Coverage Check untuk listFiles

**File:** `src/main/agent/agent-tool-dispatch.ts`

```typescript
listFiles({
  directory: 'src',
  purpose: 'structure' | 'existence_check' | 'search_followup'
})
```

Runtime hanya memblokir `purpose: "search_followup"` jika `searchCode` yang sukses
sudah mencakup scope yang sama atau lebih luas. `structure` dan `existence_check`
tetap diizinkan karena `searchCode` tidak mengembalikan struktur direktori lengkap.

### 2. Tambah Instruksi dan Tool Contract

**File:** `src/main/services/system-prompt-service.ts` dan `src/main/tools/filesystem-tools.ts`

```typescript
'If searchCode returned matching files, do not use listFiles with purpose
"search_followup" in the covered directory tree. Use structure or
existence_check only for those distinct needs.',
```

### 3. Gunakan Exact Dedup Existing untuk listFiles

Tidak ditambahkan mekanisme dedup kedua. `normalizeToolArgsForDedup()` sudah
menangani pemanggilan `listFiles` identik dengan normalisasi path.

**Berkas Terdampak:**

1. **`src/main/agent/agent-tool-dispatch.ts`**
   - Tambah Similar Search Scope check untuk `listFiles`
   - Tambah dedup logic untuk `listFiles` per directory

2. **`src/main/services/system-prompt-service.ts`**
   - Tambah instruksi tentang `listFiles` setelah `searchCode`

3. **`src/main/agent/__tests__/agent-tool-hygiene.test.ts`**
   - Tambah test case untuk Similar Search Scope issue
   - Tambah test case untuk listFiles dedup

**Next Steps:**

1. ✅ Documentasi issue ini (ISSUE-042)
2. ✅ Implementasi intent-aware search coverage check untuk `listFiles`
3. ✅ Gunakan exact dedup existing untuk `listFiles`
4. ✅ Tambah purpose contract dan instruksi di system prompt
5. ✅ Tambah unit test coverage dan false-positive paths
6. ✅ Audit ulang session dan temukan cross-tool issue pada `searchCode`
7. ✅ Tambah `scopeIntent` untuk membedakan repeat eksplisit user dari repeat model
8. ✅ Tambah `resultIntent` untuk menghentikan `grepFile` setelah hasil `files_only`
9. ✅ Tambah status `skipped` agar hygiene guard tidak tampil sebagai failure
10. ✅ Test ulang prompt broad search → explicit narrow search pada session baru

**Tool Governor Foundation:**

- ✅ Existing high-confidence hygiene policies now run through one governor boundary.
- ✅ Run-local metrics track visible/requested/executed/skipped/failed tool calls.
- ✅ Progress events and consecutive no-progress calls are observed passively.
- ✅ Raw versus context result size and estimated token savings are logged.
- ✅ Run-local result cache: full_file_already_read cache hit via `fullReadHistory` + `readRangeHistory`
- ✅ Adaptive budget: `MAX_TOTAL_TOOL_CALLS_BY_TASK` + `search-read-quota` per task type
- ✅ Deterministic tool visibility: OpenCode receives only tools selected by the agent resolver
- ✅ Adaptive reflection/reserve thresholds: `max(6, targets * 1.5)` / `max(8, targets * 2)`
- ✅ `codebase_analysis` + `explicit_audit` added to `isActionTask` for budget + completion gate
- ✅ Verification policy: grepFile structural patterns allowed after write, identical reread blocked
- ✅ `getProjectTree` + `listFiles` + `searchCode` populate `targetCoverage` ledger
- ✅ `markModified` auto-adds undiscovered paths to ledger (e.g., `createFile` after `getProjectTree`)
- ✅ Task-type-aware completion gate: analysis tasks treat `inspected` as resolved
- ✅ Incomplete notice mentions `editFile` hint
- ✅ System prompt: "Do not scan from `.` or `/` — project root already configured"

**Capability & Read-Budget Hardening:**

- ✅ Legacy `writeFile` and `executeCommand` capabilities map to current write/terminal tools.
- ✅ Existing executor rows are migrated to current tool names.
- ✅ OpenCode receives only tools selected by the agent resolver.
- ✅ Action tasks fail capability preflight before reading when no write tool exists.
- ✅ Full-file reads prevent redundant range reads on the same file.
- ✅ Action tasks trigger reflection after six reads and reserve budget after eight reads.
- ✅ OpenCode and AgentRouter final responses strip ASCII and full-width DSML markup.
- ✅ Runs ending without a successful write explicitly report incomplete implementation.

**Related Files:**

- `src/main/agent/agent-tool-dispatch.ts` — Hygiene implementation
- `src/main/services/system-prompt-service.ts` — System prompt instructions
- `src/main/agent/__tests__/agent-tool-hygiene.test.ts` — Unit tests
- `scratch/tool-calls-test/test-scenarios.md` — Test scenarios
- `scratch/tool-calls-test/run-tests.ts` — Test runner

---

## ISSUE-043: Tool Governor Large Refactor - Skip Efektif tetapi Scope Tidak Selesai

**Status:** ⚙️ SEDANG BERJALAN (Stage 1-5 selesai, masih ada improvement)

**Session ID:** `b106068f-4277-4394-ba40-7c269ce42aa2`

**Conversation ID hasil pengujian terbaru:** `6cfb4eba-865c-45c7-b906-680aa2ed81c1` (session `03dc9f16`)

**Query SQLite untuk session ini:**
```bash
sqlite3 -readonly ~/.myagent/data.db "
SELECT tc.step, tc.tool_name, tc.status, substr(tc.tool_args, 1, 130) as args
FROM tool_calls tc
WHERE tc.conversation_id = '6cfb4eba-865c-45c7-b906-680aa2ed81c1'
ORDER BY tc.step, tc.created_at;
"

sqlite3 -readonly ~/.myagent/data.db "
SELECT substr(content, 1, 500) as preview, length(content) as len, duration_ms
FROM conversations WHERE id = '6cfb4eba-865c-45c7-b906-680aa2ed81c1';
"
```

**Waktu pengujian:** 19 Juni 2026 sekitar 21:39 WIB

**Folder pengujian:** `scratch/tool-calls-test`

### Prompt Reproduksi

```text
Refactor semua service di src/services/ untuk menggunakan dependency injection.
Untuk setiap service, buat interface baru dan register di src/middleware/container.ts.
```

### Ringkasan Masalah

Tool Governor berhasil menghentikan banyak pembacaan redundan, memicu reflection,
menyisakan budget untuk write, dan mencegah post-write reread. Namun governor
belum memastikan bahwa seluruh target yang diminta user sudah ditemukan,
diperiksa, diubah, dan diregistrasikan sebelum run dinyatakan selesai.

Pada pengujian ini model meminta 22 tool calls:

- 11 calls berstatus `completed`
- 11 calls berstatus `skipped`
- 3 write berhasil: 2 `editFile` dan 1 `createFile`
- tidak ada raw DSML pada final response

Distribusi tool call:

| Tool            | Completed | Skipped |
| --------------- | --------- | ------- |
| `readFile`      | 3         | 4       |
| `readFileLines` | 0         | 4       |
| `searchCode`    | 3         | 0       |
| `grepFile`      | 2         | 3       |
| `editFile`      | 2         | 0       |
| `createFile`    | 1         | 0       |
| **Total**       | **11**    | **11**  |

Alasan skip yang tercatat:

| Reason                           | Count | Penilaian                                                        |
| -------------------------------- | ----- | ---------------------------------------------------------------- |
| `full_file_already_read`         | 4     | Benar, range read tidak diperlukan setelah full read             |
| `duplicate_tool_call`            | 2     | Benar, call identik tidak perlu dieksekusi ulang                 |
| `read_budget_reserved_for_write` | 2     | Guardrail bekerja, tetapi terlalu cepat untuk large refactor     |
| `post_write_verification`        | 2     | Mengurangi reread, tetapi belum menggantikan validasi build/test |
| `reflection_required`            | 1     | Benar sebagai loop breaker                                       |

### Hasil Aktual

Folder `src/services/` berisi tujuh service:

1. `api.ts`
2. `cache-service.ts`
3. `logger-enhanced.ts`
4. `logger.ts`
5. `notification-service.ts`
6. `payment-service.ts`
7. `user-service.ts`

Agent hanya mengubah:

- `src/services/api.ts`
- `src/services/logger.ts`
- membuat `src/middleware/container.ts`

Container hanya meregistrasikan:

- `ILogger` / `Logger`
- `IApiClient` / `ApiClient`

Service berikut belum direfactor dan belum diregistrasikan:

- `cache-service.ts`
- `logger-enhanced.ts`
- `notification-service.ts`
- `payment-service.ts`
- `user-service.ts`

Final response tetap menggunakan judul `Refactor Selesai — Dependency Injection`
dan hanya menjelaskan perubahan pada tiga file. Artinya write memang berhasil,
tetapi klaim penyelesaian tidak sesuai dengan scope prompt.

### Expected Behavior

Untuk task dengan scope seperti “semua service”, runtime perlu memastikan:

1. seluruh target file diinventarisasi sebelum implementasi;
2. setiap target memiliki status yang eksplisit;
3. read budget menyesuaikan jumlah dan ukuran target;
4. write dilakukan untuk seluruh target yang relevan;
5. hasil write divalidasi menggunakan check yang sesuai;
6. final response hanya menyatakan selesai jika coverage target terpenuhi.

Jika hanya sebagian target selesai, final response harus menyatakan
`partial/incomplete` dan menyebutkan target yang belum diproses.

### Root Cause Sementara

#### 1. Governor mengukur jumlah read, bukan coverage task

Threshold reflection setelah enam read dan reserve-for-write setelah delapan read
bersifat global. Untuk large refactor dengan tujuh service, threshold ini dapat
aktif sebelum semua file target diperiksa.

#### 2. Tidak ada Target Coverage Ledger

Runtime belum memiliki state seperti:

```typescript
interface TargetCoverageEntry {
  path: string
  status: 'discovered' | 'inspected' | 'modified' | 'verified' | 'skipped'
  reason?: string
}
```

Akibatnya governor mengetahui jumlah call dan progress event, tetapi tidak tahu
bahwa lima dari tujuh service belum disentuh.

#### 3. Successful write dianggap progress cukup

`write_applied: 3` membuktikan tiga operasi file berhasil secara I/O. Metrik ini
belum membuktikan bahwa semua target selesai atau hasilnya valid secara TypeScript.

#### 4. Post-write verification terlalu agresif

Reread file yang baru ditulis memang sering redundan. Namun blok tersebut belum
dibedakan dari validasi bernilai tinggi seperti:

- `typecheck`
- test terarah
- compile/build
- search untuk memastikan seluruh registrasi tersedia

#### 5. Finalizer hanya mengetahui ada/tidaknya write

Hardening saat ini dapat menandai run incomplete jika tidak ada write sama sekali.
Run ini memiliki tiga write, sehingga lolos meskipun scope baru selesai sebagian.

### Fitur yang Sudah Dikembangkan dan Harus Dipertahankan

Implementasi berikut sudah bekerja dan bukan target untuk dihapus:

- legacy `writeFile` dan `executeCommand` dipetakan ke tool aktif;
- migration executor memperbarui capability tool lama;
- OpenCode hanya menerima tool yang diizinkan resolver;
- capability preflight menolak action task tanpa write tool;
- exact duplicate call diblokir;
- full-file read mencegah range read redundan;
- reflection trigger mencegah inspection loop;
- read budget reservation mendorong model mulai menulis;
- post-write reread guard mencegah call identik yang tidak bernilai;
- status hygiene menggunakan `skipped`, bukan `failed`;
- final output OpenCode/AgentRouter membersihkan ASCII dan full-width DSML;
- action task tanpa successful write dilaporkan sebagai incomplete;
- metrics governor mencatat requested, executed, skipped, cache hit, progress,
  result bytes, dan decision reason.

File implementasi utama:

- `src/main/agent/tool-governor.ts`
- `src/main/agent/tool-capability.ts`
- `src/main/agent/agent-tool-dispatch.ts`
- `src/main/agent/agent-executor-context.ts`
- `src/main/agent/agent-runtime-preparer.ts`
- `src/main/agent/agent-runtime-finalizer.ts`
- `src/main/agent/agent-tools-resolver.ts`
- `src/main/providers/opencode-provider.ts`
- `src/main/providers/agentrouter-sanitize.ts`
- `src/main/db.ts`

### Rencana Improvement

#### Stage 1 - Target Discovery dan Coverage Ledger

1. Tambahkan `targetCoverage` ke `AgentExecutionContext`.
2. Deteksi prompt ber-scope kolektif seperti:
   - semua file;
   - seluruh service;
   - setiap component;
   - register each target.
3. Isi ledger dari hasil tool discovery seperti `listFiles`, `getProjectTree`,
   atau `searchCode`.
4. Update status ledger ketika file dibaca, ditulis, diverifikasi, atau sengaja
   dikecualikan dengan alasan.
5. Hindari menganggap dokumentasi/test fixture sebagai target produksi kecuali
   prompt memang mencakupnya.

#### Stage 2 - Adaptive Large-Refactor Budget

1. Ganti threshold read global dengan budget adaptif:

```text
base quota
+ discovered target count
+ complexity allowance
+ verification reserve
```

2. `read_budget_reserved_for_write` baru boleh aktif jika:
   - discovery dianggap cukup;
   - seluruh target minimal berstatus `inspected`; atau
   - target yang belum diperiksa memiliki alasan exclusion eksplisit.
3. Reflection tetap dapat aktif lebih awal, tetapi reflection tidak boleh
   otomatis menutup discovery target.
4. Pisahkan budget discovery, inspection, write, dan verification.

#### Stage 3 - Completion Gate

Sebelum finalizer menyatakan selesai:

```typescript
const unresolvedTargets = targetCoverage.filter(
  (target) => !['modified', 'verified', 'skipped'].includes(target.status)
)
```

Behavior yang disarankan:

- `0 unresolved target` dan verifikasi lolos → `completed`
- ada target belum selesai → `partial`
- tidak ada write berhasil → `incomplete`
- validation gagal → `completed_with_validation_errors` atau `partial`

Final response wajib menyebut:

- jumlah target ditemukan;
- jumlah target diubah;
- jumlah target diverifikasi;
- target yang belum selesai beserta alasannya.

#### Stage 4 - Verification Policy

1. Tetap blok exact reread setelah successful write.
2. Izinkan verification tool yang berbeda dari reread:
   - `terminal_exec` untuk typecheck/test/build yang aman;
   - `searchCode` untuk memastikan semua interface/registration tersedia;
   - targeted read hanya jika write result tidak menyediakan data yang cukup.
3. Sediakan minimal satu verification reserve untuk large refactor.
4. Successful filesystem write tidak boleh dianggap sama dengan successful
   implementation.

#### Stage 5 - Prompt dan Tool Contract

Tambahkan instruksi provider-neutral:

```text
For tasks covering all files in a directory, first build a complete target list.
Track every target through inspection and modification. Do not claim completion
while discovered targets remain unresolved.
```

Instruksi hanya menjadi guidance. Enforcement utama tetap berada di runtime
governor dan completion gate.

### Rencana Pengujian

#### Unit Test - Target Coverage

Tambahkan test pada `src/main/agent/__tests__/agent-tool-hygiene.test.ts` atau
file test governor khusus:

1. discovery tujuh service menghasilkan tujuh ledger entries;
2. membaca satu file mengubah status menjadi `inspected`;
3. successful edit mengubah status menjadi `modified`;
4. target yang sengaja dikecualikan wajib memiliki reason;
5. file di luar scope tidak menambah target coverage;
6. normalized relative/absolute path tidak membuat entry ganda.

#### Unit Test - Adaptive Budget

1. `large_refactor` dengan tujuh target tidak diblokir setelah enam read jika
   target belum seluruhnya inspected;
2. repeated read pada target yang sama tetap diblokir;
3. reflection tetap muncul saat call berulang tanpa progress;
4. reserve-for-write aktif setelah discovery dan inspection coverage cukup;
5. budget memiliki slot verification setelah successful write.

#### Unit Test - Completion Gate

1. tujuh target ditemukan, tujuh selesai → final status completed;
2. tujuh target ditemukan, dua selesai → final status partial;
3. ada write tetapi target belum lengkap → tidak boleh memakai klaim selesai;
4. tidak ada write → incomplete;
5. semua write selesai tetapi typecheck gagal → laporkan validation error;
6. final response menyebut daftar target unresolved.

#### Integration Test

Gunakan fixture `scratch/tool-calls-test`:

1. reset seluruh perubahan fixture;
2. jalankan prompt reproduksi;
3. pastikan tujuh service ditemukan;
4. pastikan setiap service memiliki interface/abstraction yang relevan;
5. pastikan seluruh service diregistrasikan di `src/middleware/container.ts`;
6. pastikan tidak ada raw DSML;
7. pastikan duplicate/full-read skip tetap bekerja;
8. jalankan typecheck atau test fixture;
9. audit DB untuk memastikan completed/skipped/failed sesuai kenyataan.

#### Query Audit Manual

```bash
sqlite3 -readonly ~/.myagent/data.db "
SELECT status, COUNT(*)
FROM tool_calls
WHERE conversation_id = 'e46c7cbe-46d2-4a0c-a51a-e33d7997c4ed'
GROUP BY status;
"
```

```bash
sqlite3 -readonly ~/.myagent/data.db "
SELECT step, tool_name, status, tool_args, tool_result
FROM tool_calls
WHERE conversation_id = 'e46c7cbe-46d2-4a0c-a51a-e33d7997c4ed'
ORDER BY step, created_at;
"
```

```bash
sqlite3 -readonly ~/.myagent/data.db "
SELECT id, role, content, duration_ms, created_at
FROM conversations
WHERE session_id = 'b106068f-4277-4394-ba40-7c269ce42aa2'
ORDER BY created_at DESC
LIMIT 4;
"
```

#### Manual Acceptance Criteria

- [x] Seluruh tujuh service ditemukan sebelum completion.
- [ ] Seluruh service memiliki interface atau abstraction DI yang sesuai.
- [ ] Seluruh service diregistrasikan di container.
- [x] Tidak ada target yang hilang tanpa exclusion reason.
- [x] Duplicate dan cached read tetap berstatus `skipped`.
- [x] Reflection tidak memutus discovery yang belum lengkap.
- [x] Read budget adaptif terhadap jumlah target.
- [x] Ada verification step setelah write.
- [x] Final response tidak mengklaim selesai untuk partial result.
- [x] Final response menyebut coverage summary.
- [x] Tidak ada raw ASCII/full-width DSML.
- [ ] Typecheck/test fixture lolos atau error dilaporkan secara jujur.

### Implementasi yang Sudah Dilakukan

#### Stage 1 - Target Coverage Ledger ✅
- `src/main/agent/target-coverage.ts` (NEW) — `TargetCoverageEntry`, `discoverTargets`, `markInspected`, `markModified`, `markVerified`, `markSkipped`, `getUnresolvedTargets`, `getCoverageSummary`, `formatCoverageNotice`
- `agent-executor-context.ts` — field `targetCoverage: TargetCoverageEntry[]`
- `agent-runtime-preparer.ts` — init `targetCoverage: []`
- `agent-tool-dispatch.ts` — hooks: `searchCode`/`listFiles`/`getProjectTree` → `discoverTargets`, `readFile` → `markInspected`, `editFile`/`createFile` → `markModified`
- `agent-tool-dispatch.ts` — `getProjectTree` hook: `result.filePaths` (not `result.children`)
- `agent-tool-dispatch.ts` — `listFiles` hook: `result.entries` (not `result.files`)
- Semua path dinormalisasi ke relative (`projectPath` di-strip)
- `markModified` auto-adds undiscovered paths (e.g., `createFile` after `getProjectTree`)

#### Stage 2 - Adaptive Budget ✅
- `tool-governor.ts` — threshold adaptif: `reflection = max(6, targets * 1.5)`, `reserve = max(8, targets * 2)`
- `tool-governor.ts` — `codebase_analysis` + `explicit_audit` added to `isActionTask`
- Reserve-for-write hanya aktif jika `allTargetsInspectedOrResolved` atau target kosong
- Reserve pending inspection: blokir dengan reason `read_budget_reserved_for_write_pending_inspection`
- `search-read-quota.ts` — `MAX_TOTAL_TOOL_CALLS_BY_TASK` per task type
- `agent-tool-dispatch.ts` — adaptive `MAX_TOTAL_TOOL_CALLS` lookup

#### Stage 3 - Completion Gate ✅
- `agent-runtime-finalizer.ts` — incomplete notice + editFile hint
- `agent-runtime-finalizer.ts` — partial completion notice + coverage summary
- Task-type-aware: `getUnresolvedTargets(ledger, taskType)` — analysis tasks treat `inspected` as resolved
- `formatCoverageNotice` task-type-aware completed count

#### Stage 4 - Verification Policy ✅
- `tool-governor.ts` — grepFile structural patterns (export/import/interface/class/function/register/const/type) allowed after write
- Identical reread setelah write → blocked
- readFileLines overlapping post-write range → blocked

#### Stage 5 - Prompt Contract ✅
- `system-prompt-service.ts` — EN+ID: "Track every target, don't claim completion with unresolved"
- `system-prompt-service.ts` — EN+ID: "Do not scan from `.` or `/` — project root already configured"

#### Additional Fixes
- `filesystem-tools.ts` — `getProjectTree` returns `filePaths` array
- `search-read-quota.ts` — `MAX_TOTAL_TOOL_CALLS_BY_TASK`: `codebase_analysis: 20→25`
- `agent-tool-dispatch.ts` — `MAX_TOTAL_TOOL_CALLS_PER_RUN` replaced with adaptive lookup

### Remaining Issues
- [ ] `createFile` not called when budget exhausted — model should use `editFile` if file exists
- [ ] Path confusion after context compaction — model loses project path
- [ ] `getProjectTree` auto-discovers ALL files (30+), not just scope-relevant ones
- [ ] `formatCoverageNotice` partial branch: "0 selesai" for analysis tasks when inspected count is wrong

### Session Test Terbaru: `03dc9f16-d4f6-44db-b66d-90fc803a61ff`

**Waktu:** 20 Juni 2026, 05:48 WIB

**Prompt:**
```
fokus pada folder scratch/tool-calls-test. Analisis struktur project ini dan dokumentasikan
arsitektur di src/ARCHITECTURE.md. Sebutkan setiap file di src/services/ dan src/middleware/
beserta perannya.
```

**Hasil:**
- **22 tool calls:** 21 completed, 1 failed
- **1x `getProjectTree`** (step 1) — discovery 30 files
- **19x `readFile`** (steps 2-6) — 7 services + 3 middleware + 9 file lain (auth, config, index, processor, types, logger)
- **1x `createFile`** (step 7) — `ARCHITECTURE.md` berhasil dibuat (269 lines, 12KB)
- **1x failed:** `utils.ts` (root) — file tidak ada
- **Response:** 3,544 karakter, 73 detik
- **Completion gate:** "30 ditemukan, 20 selesai, 10 belum diselesaikan"

**10 file unresolved (discovered only, tidak dibaca):**
- `src/db/handler1.ts`, `src/db/handler2.ts`
- `src/routes/profile.ts`, `src/routes/user.ts`
- `src/utils/helpers.ts`
- `src/SECURITY_AUDIT.md`
- `README.md`, `run-tests.ts`, `test-scenarios.md`, `utils.ts` (root)

**Analisis:**
- ✅ Completion gate benar: 20 file diproses (19 inspected + 1 modified), 10 discovered
- ✅ `codebase_analysis` task: `inspected` = resolved → 20 selesai benar
- ✅ Tidak ada scan ulang dari `.` — model langsung ke `scratch/tool-calls-test`
- ✅ `createFile` berhasil dibuat
- ⚠️ 1 failed read (`utils.ts`) — model coba baca file di root yang tidak ada
- ⚠️ 10 file unresolved — tapi di luar scope prompt (hanya services + middleware yang diminta)

### Definition of Done

Issue dianggap selesai jika prompt reproduksi:

1. memproses seluruh tujuh service atau memberikan exclusion reason yang valid;
2. menghasilkan container dengan registrasi seluruh service yang relevan;
3. melakukan verification terarah;
4. mempertahankan hygiene skip yang sudah bekerja;
5. tidak mengklaim complete saat target coverage masih parsial;
6. memiliki unit test, integration test, dan bukti audit session baru.

### Catatan untuk AI Agent Berikutnya

Jangan menilai issue hanya dari jumlah tool call yang berkurang. Tujuan governor
bukan sekadar menekan call, tetapi memaksimalkan penyelesaian task dengan biaya
yang terkendali. Pertahankan guardrail high-confidence yang sudah ada, lalu
tambahkan coverage-aware budgeting dan completion gate di atasnya.
