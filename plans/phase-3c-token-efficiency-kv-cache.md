# PLAN-3C: Token Efficiency Layer (Split Index)

> **Status: 🟢 SPLIT** — Plan original dipecah menjadi 4 sub-phase setelah architecture review pada 22 Juni 2026.
>
> Plan ini sekarang berfungsi sebagai **index** ke 4 file split yang masing-masing fokus pada satu concern.

---

## Kenapa Di-Split

Architecture review menemukan plan original mencampur 4 concern berbeda yang membuat eksekusi rentan:

1. **Context compaction** — meringkas hasil tool besar sebelum masuk message history
2. **Tool execution deduplication** — skip eksekusi tool ketika hasil pasti tidak berubah
3. **Runtime fact memory** — typed knowledge dengan provenance & invalidation
4. **Provider prompt cache observability** — telemetry untuk cache di sisi provider (Anthropic/Gemini/OpenAI)

Concern 1+2+3 adalah **MyAgent Tool Result Cache** (dikontrol penuh oleh runtime). Concern 4 adalah **Provider Prompt Cache** (dikontrol provider, hanya bisa diukur via raw usage telemetry). Dua hal ini wajib dibedakan tegas — jangan dicampur ke satu "cache hit rate".

Selain itu, "Semantic KV Cache" original terlalu ambigu dan rentan stale knowledge. Dalam split baru, konsep ini diganti dengan **Typed Runtime Facts** yang punya kind terbatas + invalidation eksplisit.

---

## Sub-Phases

| Phase    | File                                                                             | Scope                                                          | Prioritas                 | Dependency                  |
| -------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------------------------- | --------------------------- |
| **3C-A** | [phase-3c-a-compact-tool-result.md](./phase-3c-a-compact-tool-result.md)         | Deterministic per-tool compaction formatter + raw result store | **MVP #1**                | None                        |
| **3C-B** | [phase-3c-b-priority-aware-trimming.md](./phase-3c-b-priority-aware-trimming.md) | Priority-aware message trimming + content-hash dedup           | **MVP #1** (paralel 3C-A) | 3C-A direkomendasikan       |
| **3C-C** | [phase-3c-c-safe-cache-typed-facts.md](./phase-3c-c-safe-cache-typed-facts.md)   | Safe exact tool result cache + typed runtime facts             | Setelah MVP stabil        | 3C-A wajib, 3C-B dianjurkan |
| **3C-D** | [phase-3c-d-provider-kv-telemetry.md](./phase-3c-d-provider-kv-telemetry.md)     | Provider prompt cache telemetry (observability)                | Independen                | Independen dari 3C-A/B/C    |

---

## Urutan Eksekusi yang Direkomendasikan

```text
MVP (Wave 1):
  3C-A  Compact Tool Result   ──┐
                                 ├──▶  Wave 1 done → measure token reduction
  3C-B  Priority Trimming     ──┘

Wave 2 (setelah Wave 1 stabil + measurable benefit):
  3C-C  Safe Cache + Typed Facts

Wave 3 (independen, bisa kapan saja sesuai kapasitas):
  3C-D  Provider KV Telemetry
```

**Setelah Wave 1**, evaluasi:

- Apakah `compactionRatio` mencapai target ≥0.6 untuk run dengan tool besar?
- Apakah token usage NAIK atau TURUN over baseline?
- Apakah priority trimming menjaga user request terbaru utuh?

Jika ya → lanjut Wave 2.

---

## Konsep yang DITOLAK (Tidak Akan Diimplementasi)

| Konsep di plan original                                            | Alasan ditolak                                                                                          | Pengganti                                                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Semantic KV Cache bebas** (key berbasis "makna" lintas args)     | False positive risk tinggi — symbol bisa dihapus/dipindah, hasil similarity matching tidak ground truth | **Typed Runtime Facts** dengan kind terbatas + invalidation eksplisit (di 3C-C)                    |
| **Result reference (`tr_xxx`) sebagai pengganti context ke model** | Model tidak punya cara reliable untuk "buka" `tr_xxx` tanpa grounding                                   | `_tr` jadi **internal-only** untuk audit/raw lookup; model tetap menerima compact summary langsung |
| **Cross-run cache persistence**                                    | Invalidation cross-run butuh git revision + file mtime tracking yang kompleks dan rentan race           | Lifetime cache per-run; reset di awal run baru                                                     |
| **LLM-based summarization untuk semua tool output**                | Biaya dan latency tinggi; non-deterministic; tidak sebanding benefit                                    | Deterministic formatter per-tool (di 3C-A)                                                         |
| **Single "cache hit rate" yang gabung tool + provider**            | Beda layer, beda invalidation, beda cost — gabung jadi misleading                                       | Dua namespace metric terpisah: `runtime.tool.cache.*` dan `provider.prompt.cache.*`                |

---

## File Original (Sebelum Split)

File ini sebelumnya berisi spesifikasi mentah konsep 1-4 sebagai satu paket. Setelah split, konten detail pindah ke 4 file di atas. Yang tertinggal di sini adalah **index navigation** + **prinsip-prinsip lintas-phase** + **konsep yang ditolak**.

---

## Cross-Phase Principles

Berlaku untuk semua sub-phase:

### 1. Separation: Tool Cache vs Provider Cache

```text
MyAgent Tool Result Cache  (3C-A/B/C)
  = cache aplikasi untuk hasil tool
  = menghemat eksekusi tool dan context output
  = dikontrol sepenuhnya oleh runtime MyAgent

Provider Prompt Cache  (3C-D)
  = cache internal provider (Anthropic/Gemini/OpenAI)
  = menghemat prefill, latency, dan biaya input
  = hanya bisa dianggap hit jika provider return usage metrics cache-read
```

Jangan dijumlahkan. Jangan dicampur ke satu metric. Lint rule jika perlu.

### 2. No LLM in the Loop untuk Compaction

Semua formatter di 3C-A deterministic. LLM call tambahan untuk meringkas adalah anti-pattern: mahal, lambat, non-deterministic.

### 3. Raw Selalu Tersedia (Internal)

Setiap compact result punya raw counterpart di `rawResultStore` (3C-A) untuk audit/debug. Raw tidak masuk message context, tapi tersedia via `_tr` ID.

### 4. Invalidation Eksplisit, Bukan Heuristic

Cache (3C-C) hanya valid kalau fingerprint match. Tidak ada similarity matching, tidak ada "kemungkinan masih valid". Workspace write → invalidate. Commit → invalidate refs. TTL expiry → miss.

### 5. Observability untuk Validasi ROI

Sebelum claim sukses fase mana pun, telemetry wajib tunjukkan token reduction yang measurable. Kalau ratio <0.3 atau token usage NAIK, rollback.

### 6. Feature Flag Per Sub-Phase

Tiap sub-phase punya flag terpisah (`COMPACT_TOOL_RESULTS_ENABLED`, `PRIORITY_TRIMMING_ENABLED`, `TOOL_RESULT_CACHE_ENABLED`, `RUNTIME_FACTS_ENABLED`, `PROVIDER_CACHE_TELEMETRY_ENABLED`). Memungkinkan rollback granular tanpa revert kode.

---

## Acceptance Master (lintas phase)

- [ ] **Wave 1**: 3C-A + 3C-B merged + flagged on → measured `rawTokensSaved > 0`
- [ ] **Wave 1**: priority trimming tidak pernah drop user request terbaru
- [ ] **Wave 1**: guard regression test pass (read/search/write history akurat)
- [ ] **Wave 2**: 3C-C merged + flagged on → measured `exactCacheHits > 0`
- [ ] **Wave 2**: zero stale cache hit detected dalam test integrasi
- [ ] **Wave 3**: 3C-D merged → cache telemetry visible di UI untuk minimal 2 provider
- [ ] **Cross-cut**: dua namespace metric (`runtime.tool.*` vs `provider.prompt.*`) tidak overlap

---

## Roadmap Setelah PLAN-3C

Setelah seluruh wave 3C selesai dan stabil:

1. **Phase 4: Tool Call Orchestration** — planner/executor/reviewer dengan light ordering rules
2. **Outbound `cache_control` markers** untuk provider yang explicit cache (Anthropic direct, Gemini) — separate phase
3. **Native Anthropic adapter** (lepas dari AgentRouter proxy) — separate phase
4. **Cross-run cache persistence** dengan git revision-based invalidation — jika diperlukan

Lihat [phase-4-tool-call-orchestration.md](./phase-4-tool-call-orchestration.md) untuk roadmap orchestration.
