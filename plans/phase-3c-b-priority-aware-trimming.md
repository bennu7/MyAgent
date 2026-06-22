# PLAN-3C-B: Priority-Aware Message Trimming + Content-Hash Dedup

> **Status: 📋 PLANNING** — Bagian kedua dari split PLAN-3C. **MVP priority #1** (paralel dengan 3C-A).
>
> **Parent:** [phase-3c-token-efficiency-kv-cache.md](./phase-3c-token-efficiency-kv-cache.md)
> **Splits:** [3C-A](./phase-3c-a-compact-tool-result.md) · [3C-B](./phase-3c-b-priority-aware-trimming.md) (this) · [3C-C](./phase-3c-c-safe-cache-typed-facts.md) · [3C-D](./phase-3c-d-provider-kv-telemetry.md)

---

## Konteks

`trimMessagesToBudget()` di `budget/message-budget.ts:10-36` saat ini bekerja FIFO: drop pair assistant+tool tertua sampai budget terpenuhi. Tidak ada awareness:

- Mana pesan paling penting (user request terbaru, system constraint)
- Apakah tool result lama sudah punya compact summary yang lebih ringkas dari raw
- Apakah dua tool result berbeda step memiliki content identik (re-read file yang sama)

`pruneOlderToolResults()` (line 42-122) hanya truncate semua tool result lama ke 1000 char — terlalu agresif, terlalu generic, tidak peduli prioritas.

PLAN-3C-B mengubah trimming menjadi **priority-aware**: drop tier rendah dulu, simpan tier tinggi sampai terpaksa.

---

## Tujuan

1. Pastikan **user request terbaru, system prompt, dan last successful write** tidak pernah di-drop kecuali budget impossible
2. Drop **raw search output lama** sebelum drop compact summary
3. Drop **tool result dengan content hash identik dengan yang lebih baru** (re-read deduplication)
4. Pertahankan invariant: total token post-trim ≤ target budget

---

## Prinsip Desain

### 1. Tier-based, bukan age-based

Setiap message diberi tier prioritas. Trimming iterates dari tier paling rendah. Hanya turun ke tier lebih tinggi jika tier bawah sudah habis.

### 2. Compaction adalah teman trimming

Phase 3C-A mengisi `_tr` di compact result. 3C-B leverage `_tr` untuk:

- Identifikasi mana yang sudah compact (tier 2) vs raw (tier 3)
- Content hash dari raw store untuk dedup

### 3. Invariant: user terbaru aman

Test wajib: user message terbaru di-mark `protected: true`. Drop loop skip protected entries kecuali messages.length ≤ minimum survivor count (2 = system + last user).

---

## Priority Tier (drop dari bawah ke atas)

```
TIER 0 (never drop, kecuali budget impossible):
  - System prompt (di luar trim scope, tapi tetap reserved)
  - User request terbaru
  - Last assistant message dengan tool calls
  - Last tool result message
  - Last successful write confirmation (jika berhubungan dengan task aktif)

TIER 1 (drop dengan trim/compaction first):
  - Older user/assistant exchanges yang masih relevan ke task
  - Successful write/edit confirmations terbaru-1
  - Located target facts (post 3C-C, sementara tidak ada)

TIER 2 (drop with summary fallback):
  - Compact tool summaries yang lebih lama (sudah pendek)
  - Error/warning yang sudah resolved oleh write berikutnya

TIER 3 (drop first):
  - Raw search output lama yang sudah punya compact (cek via _tr)
  - Duplicate warning lama
  - Verbose terminal output lama (terutama yang sudah ada exit code di message lebih baru)
  - Failed search yang sudah tidak relevan (search pattern berhasil di step setelahnya)

TIER 4 (drop immediately if found):
  - Tool result dengan content hash identik dengan tool result lebih baru (kecuali user-requested repeat)
```

---

## Content-Hash Dedup

Setiap tool result message di-attach `contentHash` saat dibuat:

```ts
// Saat tool-dispatch push tool result
contentHash = sha1(normalizedRawJson)
```

Dedup logic:

```ts
// Iterate dari paling baru ke paling lama
const seenHashes = new Set<string>()
for (let i = messages.length - 1; i >= 0; i--) {
  const msg = messages[i]
  if (msg.role !== 'tool' || !msg.toolResults) continue
  for (const tr of msg.toolResults) {
    if (!tr.contentHash) continue
    if (seenHashes.has(tr.contentHash)) {
      // mark for drop (TIER 4)
      msg._dropCandidate = true
    } else {
      seenHashes.add(tr.contentHash)
    }
  }
}
```

**Catatan**: dedup berlaku **per tool name + path** (jika ada path). Re-read file A sama dengan re-read file A; tidak dianggap dedup dengan re-read file B walau content kebetulan identik. Hash dibuat dari `(toolName, normalizedArgsKey, rawContent)`.

---

## Threshold

```ts
const MIN_SURVIVOR_COUNT = 2 // minimal sisakan: system + last user
const TIER_DROP_RATIO = 0.7 // drop tier rendah sampai 70% budget terpenuhi sebelum naik tier
const CONTENT_HASH_DEDUP_ENABLED = true // toggle untuk debugging
const PRIORITY_TRIMMING_LOG_DROPS = true // log setiap drop dengan tier+reason
```

---

## Acceptance Criteria

1. **Protected invariant**: user message terbaru tidak pernah di-drop walau budget terpakai 95% — kecuali messages.length sudah ≤ MIN_SURVIVOR_COUNT
2. **Tier order**: log entry menunjukkan drop selalu mulai dari Tier 4 → 3 → 2 → 1
3. **Content hash dedup**: tool result dengan hash identik (re-read file unchanged) → older di-drop
4. **Compact summary preserved**: pair dengan compact (`_tr` present) di-drop setelah pair tanpa compact pada tier yang sama
5. **Invariant test**: setelah `trimMessagesToBudget()`, `tokenManager.estimateRequestTokens()` ≤ target budget
6. **Logging**: setiap drop emit log line: `[trim] tier=N reason=X dropped_msg_idx=Y bytes_saved=Z`
7. **Feature flag** `PRIORITY_TRIMMING_ENABLED=false` → fallback ke `pruneOlderToolResults` versi lama
8. **No regression**: existing test untuk `pruneOlderToolResults` dan `pruneOlderToolCallArgs` tetap pass (jadikan internal layer 1)

---

## Non-Goals (untuk 3C-B)

- Tidak implementasi cache lookup (itu 3C-C)
- Tidak ubah compactor (itu 3C-A — 3C-B konsumen, bukan produsen)
- Tidak persist drop history cross-run
- Tidak modify `trimMessagesToBudget()` signature (breaking change risk)
- Tidak ubah behavior `pruneOlderToolCallArgs()` (sudah cukup baik untuk args)

---

## Dependency

- `budget/message-budget.ts:10-179` — refactor target utama
- `services/token-manager.ts:23` — `estimateTokens` untuk budget check
- 3C-A (`_tr` field di compact result) — wajib selesai untuk content-hash dedup yang efektif
- `runtime/context.ts:88` — `lastToolResultsForFallback` tetap di-skip dari trimming (out of scope)

---

## File yang Diubah

| File                                        | Perubahan                                                                                                                   |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `src/main/agent/budget/message-budget.ts`   | Refactor `trimMessagesToBudget()` menjadi tier-based; tambah `assignTier()`, `dropByTier()`, `dedupByContentHash()` helpers |
| `src/main/agent/budget/index.ts`            | Export helper baru                                                                                                          |
| `src/main/providers/types.ts`               | Tambah optional `contentHash?: string` di `Message.toolResults[*]`                                                          |
| `src/main/agent/execution/tool-dispatch.ts` | Tambah `contentHash` saat membuat tool result entry                                                                         |

---

## Tier Assignment Algorithm

```ts
function assignTier(msg: Message, idx: number, messages: Message[]): 0 | 1 | 2 | 3 | 4 {
  // TIER 0
  if (idx === 0 && msg.role === 'system') return 0
  if (isLastUserMessage(msg, messages)) return 0
  if (isLastAssistantWithTools(msg, messages)) return 0
  if (isLastToolMessage(msg, messages)) return 0

  // TIER 4 — content hash duplicate
  if (msg.role === 'tool' && hasDuplicateContentHashLater(msg, messages)) return 4

  // TIER 3 — raw output that has compact equivalent
  if (msg.role === 'tool' && hasCompactEquivalent(msg) && !isRecentEnough(msg)) return 3

  // TIER 3 — failed/superseded
  if (isFailedAndSuperseded(msg, messages)) return 3

  // TIER 2 — old compact summary (already small but droppable)
  if (msg.role === 'tool' && hasCompactSummary(msg) && idx < messages.length - 6) return 2

  // TIER 1 — default for older exchanges
  return 1
}
```

Implementasi `hasCompactEquivalent`, `hasDuplicateContentHashLater`, dll. di-export untuk testing.

---

## Drop Algorithm

```ts
function trimMessagesToBudget(messages, systemPrompt, tools, budget): Message[] {
  const argPruned = pruneOlderToolCallArgs(messages) // existing
  const pruned = pruneOlderToolResults(argPruned) // existing (kept as L1)

  if (!PRIORITY_TRIMMING_ENABLED) {
    return legacyTrim(pruned, systemPrompt, tools, budget)
  }

  let trimmed = [...pruned]
  let tier: 4 | 3 | 2 | 1 = 4

  while (trimmed.length > MIN_SURVIVOR_COUNT && estimateRequest(trimmed) > budget) {
    const idxToDrop = findFirstDroppable(trimmed, tier)
    if (idxToDrop === -1) {
      tier = (tier - 1) as 3 | 2 | 1
      if (tier < 1) break // out of options
      continue
    }

    // Always drop assistant+tool pair together to avoid orphan tool result
    if (trimmed[idxToDrop].role === 'tool' && trimmed[idxToDrop - 1]?.role === 'assistant') {
      logDrop(tier, trimmed[idxToDrop - 1], 'paired-assistant')
      logDrop(tier, trimmed[idxToDrop], 'tool-result')
      trimmed.splice(idxToDrop - 1, 2)
    } else {
      logDrop(tier, trimmed[idxToDrop], 'single')
      trimmed.splice(idxToDrop, 1)
    }
  }

  return trimmed
}
```

---

## Rollback Strategy

Feature flag `PRIORITY_TRIMMING_ENABLED`:

- Settings key: `agent.trimming.priorityAware.enabled`, default `true`
- Jika `false`: fallback ke logic existing `trimMessagesToBudget()` lama
- Rollback criteria:
  - User request terbaru pernah ke-drop → emergency disable
  - Token usage NAIK >5% over baseline → disable
  - Log pollution dari drop event → tune `PRIORITY_TRIMMING_LOG_DROPS=false`

---

## Risiko & Mitigasi

| Risiko                                              | Severity   | Mitigasi                                                                  |
| --------------------------------------------------- | ---------- | ------------------------------------------------------------------------- |
| User request terbaru kena drop                      | Critical   | Invariant unit test yang spesifik untuk ini; feature flag emergency off   |
| Content hash false negative (whitespace difference) | Low-Medium | Normalize whitespace sebelum hash; test dengan fixture berbeda whitespace |
| Content hash false positive (kebetulan match)       | Very Low   | SHA-1 collision rate ignorable untuk skala message context                |
| Tier assignment salah → drop yang penting           | High       | Unit test per tier classifier; log every drop                             |
| Algorithm O(n²) jadi lambat                         | Low        | Messages history capped per session (~50); benchmark sebelum merge        |
| Pair drop merusak orphan handling                   | Medium     | Test dengan messages.length=3, ensure pair drop tidak meninggalkan orphan |

---

## Verifikasi

1. `bun run typecheck`
2. `bun run build`
3. Unit test `budget/__tests__/message-budget.test.ts`:
   - Existing tests untuk `pruneOlderToolResults` tetap pass
   - Test baru: tier assignment per kondisi
   - Test baru: invariant (user terbaru tidak drop)
   - Test baru: content hash dedup
   - Test baru: pair drop integrity
4. Manual test: run agent dengan task panjang (banyak tool call), observe log untuk lihat tier mana yang di-drop
5. Toggle off flag → behavior identik existing
6. Cek end-of-run: total token usage harus ≤ baseline atau lebih rendah

---

## Telemetry

Tambah ke `ToolGovernorMetrics` (atau modul terpisah):

```ts
interface TrimmingMetrics {
  trimInvocations: number
  totalDropsPerTier: Record<0 | 1 | 2 | 3 | 4, number>
  contentHashDedupCount: number
  protectedTier0Saves: number // kali tier 0 di-skip saat algorithm coba drop
}
```

Log per drop:

```text
[trim] tier=3 reason=raw-output-has-compact idx=12 saved_tokens=823
[trim] tier=4 reason=content-hash-dup idx=8 hash=a3f7... saved_tokens=1200
```

---

## Roadmap Setelah 3C-B

- **3C-C** akan menambahkan typed facts yang masuk Tier 1-2 (high priority dipertahankan)
- **Phase 4 orchestration** baru relevan setelah trimming + compaction stabil
