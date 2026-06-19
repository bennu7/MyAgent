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

**Status:** ⚙️ SEDANG BERJALAN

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
10. 🔲 Test ulang prompt broad search → explicit narrow search pada session baru

**Related Files:**

- `src/main/agent/agent-tool-dispatch.ts` — Hygiene implementation
- `src/main/services/system-prompt-service.ts` — System prompt instructions
- `src/main/agent/__tests__/agent-tool-hygiene.test.ts` — Unit tests
- `scratch/tool-calls-test/test-scenarios.md` — Test scenarios
- `scratch/tool-calls-test/run-tests.ts` — Test runner
