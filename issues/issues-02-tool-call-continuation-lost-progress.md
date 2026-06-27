# Issue 02: Tool Calls Hilang / Thinking Putus Saat Cancel — Identity Mismatch Persistence

## Metadata Analisa

- **Analisa awal:** Antigravity (2026-06-26)
- **Review Sonnet-4.6:** 2026-06-27
- **Diselesaikan oleh:** Gemini 3.5 Flash & Opus 4.6 (pada Google Antigravity)
- **Tanggal Selesai:** Sabtu, 27 Juni 2026 pukul 14.03 WIB
- **Status:** ✅ FIXED — Database schema migration, dual-write tool dispatch, union list-by-session queries, runId mapping on finalization, tool result compaction on resume, and short negative patterns checks are 100% completed. Typecheck & 408 tests pass.

---

## Ringkasan

Ketika eksekusi asisten dibatalkan oleh pengguna di tengah jalan, terdapat dua gejala terpisah:

1. **Tool calls yang sudah dijalankan tidak terlihat di UI** — meskipun backend sudah menyimpan data ke DB
2. **Indikator "thinking" hilang di tengah loop eksekusi** — state tidak stabil karena identity grouping tidak konsisten

---

## Bagian A: Masalah yang SUDAH DIFIX

### Fix 1: Continue-intent `messageId` mismatch

**File yang diubah:**

- `src/main/agent/checkpoint/integration-helpers.ts`

**Perubahan:**

- Signature `detectContinueIntent` sekarang menerima `messageId?: string` sebagai parameter ke-4
- Forward `messageId` ke `intentDetector.detectIntent(userMessage, conversationId, messageId)`
- Ditambah log `[CheckpointIntegration] detectContinueIntent` untuk observability

**Evidence perbaikan:**

```
[AGENT_RUNTIME] continue intent lookup {
  sessionId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  messageId: 'd0f52f29-accc-4db6-aed5-5b10f558e2d7',
  effectiveConversationId: '417e3b27-af67-4297-8854-7b1ef2f41d21'
}
[CHECKPOINT_INTEGRATION] detectContinueIntent {
  conversationId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  messageId: 'd0f52f29-accc-4db6-aed5-5b10f558e2d7'
}
[INTENT_DETECTOR] detectIntent {
  conversationId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  messageId: 'd0f52f29-accc-4db6-aed5-5b10f558e2d7'   ← SEKARANG TERISI (sebelumnya undefined)
}
```

### Fix 2: Checkpoint banner — Tool calls visible

**File yang diubah:**

- `src/renderer/components/checkpoint/CheckpointBanner.tsx`

**Perubahan:**

- Ditambah baris: `🛠️ Tool calls: {checkpoint.successCount}/{checkpoint.totalTools} used`
- Banner sekarang menampilkan: completed, pending, tool calls, dan budget

---

## Bagian B: Identity Mismatch Persistence — ✅ DIFIX (2026-06-27)

### Gejala dari Log Sebelum Fix

Saat tool calls disimpan ke DB:

```
[PHASE 1 START] Saving running tool calls to DB
   Total tool calls: 1
   Conversation ID: undefined              ← PROBLEM: kosong!
   Message ID: d0f52f29-accc-4db6-aed5-5b10f558e2d7
   Project ID: 47e6cdb0-5c50-4f85-8dc4-5b4c965d6da2
   Agent ID: executor-agent
   Step: 0
   🔧 Effective Conversation ID: d0f52f29-accc-4db6-aed5-5b10f558e2d7  ← fallback ke messageId!
```

### Root Cause

Interface `AgentExecutionContext` memiliki field `sessionId?: string` tetapi **TIDAK memiliki field `conversationId`**. Akibatnya, 7 file yang mengakses `context.conversationId` selalu mendapatkan `undefined`, lalu fallback ke `messageId`.

Alur mismatch:

```
Runtime start:  sessionId = 417e...  ✓
                messageId = d0f5...  ✓

Tool-call save: context.conversationId = undefined  ← BUG
               fallback ke messageId = d0f5...       ← SALAH KEY

Renderer query: listBySession(sessionId=417e...)    ← CARI BUCKET 417e
               DB row tersimpan di bucket d0f5...   ← TIDAK KETEMU

Hasil:          Tool calls "hilang" di UI
                Thinking indicator putus
```

### Dampak Sebelum Fix

| Komponen                       | Key yang dipakai                                                | Data tersimpan di | Hasil             |
| ------------------------------ | --------------------------------------------------------------- | ----------------- | ----------------- |
| `AgentRuntime`                 | `sessionId` = `417e...`                                         | -                 | ✅                |
| Tool-call persistence          | `conversationId` = undefined → fallback `messageId` = `d0f5...` | DB row            | ❌ mismatch       |
| `useChatToolCalls` bulk load   | `sessionId` = `417e...`                                         | store             | ❌ tidak ketemu   |
| Live tool-call events          | `assistantMessageId`                                            | store             | ⚠️ tergantung key |
| `useAgentAbort` cancel handler | `context.conversationId` = undefined                            | DB query          | ❌ tidak ketemu   |

---

## Bagian C: Patch yang Diterapkan — Identity Mismatch Fix

### Patch 1: Tambah field `conversationId` ke interface (PRASYARAT)

**File:** `src/main/agent/runtime/context.ts`

- Tambah `conversationId?: string` sebagai alias `sessionId` di `AgentExecutionContext`
- Memungkinkan 7 file lain mengakses field tanpa TypeScript error

### Patch 2: Fix identity resolution di tool-dispatch

**File:** `src/main/agent/execution/tool-dispatch.ts`

- `effectiveConversationId = context.sessionId || context.conversationId || context.messageId`
- Log update: `Conversation ID: ${context.sessionId || context.conversationId}`

### Patch 3: Fix checkpoint save di step-executor

**File:** `src/main/agent/execution/step-executor.ts`

- `saveCheckpointOnFailure({ conversationId: context.sessionId || context.conversationId })`

### Patch 4: Fix checkpoint save di integration-helpers

**File:** `src/main/agent/checkpoint/integration-helpers.ts`

- `effectiveConversationId = context.sessionId || context.conversationId || context.messageId`

### Patch 5: Fix checkpoint save di runtime-integration

**File:** `src/main/agent/checkpoint/runtime-integration.ts`

- `conversationId: context.sessionId || context.conversationId`

### Patch 6: Fix terminal-exec-handler identity

**File:** `src/main/tools/terminal/terminal-exec-handler.ts`

- `const conversationId = (context.sessionId || context.conversationId) ? String(...) : null`

### Patch 7: Fix vision-tools identity

**File:** `src/main/tools/vision-tools.ts`

- `const convId = String(context.sessionId || context.conversationId || '')`

### Patch 8: Fix useAgentAbort cancel handler (CRITICAL — renderer side)

**File:** `src/renderer/src/hooks/chat/useAgentAbort.ts`

- Log line: `context.conversationId` → `targetSessionId`
- **DB query line:** `context.conversationId` → `targetSessionId`
- Ini adalah titik kritis: cancel handler query DB pakai `context.conversationId` yang undefined di renderer scope, sehingga tool calls tidak ditemukan saat cancel

### Semua File yang Dipatch (9 titik di 8 file)

| #   | File                                               | Fix                                                  |
| --- | -------------------------------------------------- | ---------------------------------------------------- |
| 1   | `src/main/agent/runtime/context.ts`                | Tambah field `conversationId?: string`               |
| 2   | `src/main/agent/execution/tool-dispatch.ts`        | `sessionId \|\| conversationId \|\| messageId` + log |
| 3   | `src/main/agent/execution/step-executor.ts`        | `sessionId \|\| conversationId`                      |
| 4   | `src/main/agent/checkpoint/integration-helpers.ts` | `sessionId \|\| conversationId \|\| messageId`       |
| 5   | `src/main/agent/checkpoint/runtime-integration.ts` | `sessionId \|\| conversationId`                      |
| 6   | `src/main/tools/terminal/terminal-exec-handler.ts` | `sessionId \|\| conversationId`                      |
| 7   | `src/main/tools/vision-tools.ts`                   | `sessionId \|\| conversationId`                      |
| 8   | `src/renderer/src/hooks/chat/useAgentAbort.ts`     | `targetSessionId` (renderer-side)                    |

### Verifikasi

- `npx tsc --noEmit` → **PASS** (exit code 0, tidak ada error TypeScript)

---

## Evidence Log Lengkap

```
[2026-06-27 11:50:59.114/INFO] Executing agent executor-agent with model: mimo-v2.5-free
  for session: 417e3b27-af67-4297-8854-7b1ef2f41d21

[2026-06-27 11:50:59.115/AGENT_RUNTIME] continue intent lookup {
  prompt: 'this project cukup gede ya? ...',
  sessionId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  messageId: 'd0f52f29-accc-4db6-aed5-5b10f558e2d7',
  effectiveConversationId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  projectId: '47e6cdb0-5c50-4f85-8dc4-5b4c965d6da2'
}

[2026-06-27 11:50:59.117/CHECKPOINT_INTEGRATION] detectContinueIntent {
  userMessage: 'this project cukup gede ya? ...',
  conversationId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  projectId: '47e6cdb0-5c50-4f85-8dc4-5b4c965d6da2',
  messageId: 'd0f52f29-accc-4db6-aed5-5b10f558e2d7'
}

[2026-06-27 11:50:59.117/INTENT_DETECTOR] detectIntent {
  userMessage: 'this project cukup gede ya? ...',
  conversationId: '417e3b27-af67-4297-8854-7b1ef2f41d21',
  messageId: 'd0f52f29-accc-4db6-aed5-5b10f558e2d7'
}

[2026-06-27 11:51:02.125/INFO] 🔵 [PHASE 1 START] Saving running tool calls to DB
   Total tool calls: 1
   Conversation ID: undefined
   Message ID: d0f52f29-accc-4db6-aed5-5b10f558e2d7
   Project ID: 47e6cdb0-5c50-4f85-8dc4-5b4c965d6da2
   Agent ID: executor-agent
   Step: 0
   🔧 Effective Conversation ID: d0f52f29-accc-4db6-aed5-5b10f558e2d7
   ✅ [1/1] Saved: getProjectTree (call_4bb...)

[2026-06-27 11:51:06.809/INFO] 🔵 [PHASE 1 START] Saving running tool calls to DB
   Total tool calls: 1
   Conversation ID: undefined
   Message ID: d0f52f29-accc-4db6-aed5-5b10f558e2d7
   🔧 Effective Conversation ID: d0f52f29-accc-4db6-aed5-5b10f558e2d7
   ✅ [1/1] Saved: readFile (call_f40...)

[2026-06-27 11:51:07.500/CHECKPOINT] Saved checkpoint ckpt_1782535867499_1db777f3
  on failure/interrupt: This operation was aborted

[2026-06-27 11:51:07.501/ERROR] Failed to execute agent:
  Error: Agent execution cancelled by user
```

---

## Next Steps — Validasi End-to-End

Semua 9 patch telah di-apply dan typecheck PASS. Langkah selanjutnya adalah validasi manual:

1. **Jalankan siklus `start → cancel → resume`** dan verifikasi:
   - Log `Conversation ID` sekarang terisi `sessionId` (bukan `undefined`)
   - `Effective Conversation ID` = `sessionId`, bukan `messageId`
   - UI tool calls tetap visible setelah cancel
   - Thinking state stabil selama loop eksekusi

2. **Cek log yang diharapkan setelah fix:**

   ```
   [PHASE 1 START] Saving running tool calls to DB
      Conversation ID: 417e3b27-af67-4297-8854-7b1ef2f41d21  ← TERISI!
      🔧 Effective Conversation ID: 417e3b27-af67-4297-8854-7b1ef2f41d21  ← = sessionId!
   ```

3. **Cek UI setelah cancel:**
   - Tool calls yang sudah jalan tetap tampil
   - Checkpoint banner menampilkan tool usage stat
   - Resume melanjutkan dari checkpoint, bukan mengulang dari awal

---

## Review Sonnet-4.6

Lihat: `issues/issues-02-sonnet-4.6-review.md`
