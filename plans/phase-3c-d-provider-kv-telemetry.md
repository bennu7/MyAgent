# PLAN-3C-D: Provider Prompt Cache Telemetry (Observability Layer)

> **Status: 📋 PLANNING** — Bagian keempat dari split PLAN-3C. **Fase terpisah** dari runtime tool cache.
>
> **Parent:** [phase-3c-token-efficiency-kv-cache.md](./phase-3c-token-efficiency-kv-cache.md)
> **Splits:** [3C-A](./phase-3c-a-compact-tool-result.md) · [3C-B](./phase-3c-b-priority-aware-trimming.md) · [3C-C](./phase-3c-c-safe-cache-typed-facts.md) · [3C-D](./phase-3c-d-provider-kv-telemetry.md) (this)
>
> **Dependency**: Independen dari 3C-A/B/C. Bisa dikerjakan paralel kalau resourcing memungkinkan, tapi prioritas setelah MVP runtime stabil.

---

## Konteks

Audit source code menemukan **observability provider prompt cache = 0**:

- `GenerateResult.usage` di `providers/types.ts:62` hanya `{ inputTokens, outputTokens }` — tidak ada field untuk cached tokens
- Tidak ada satu pun provider adapter (`agentrouter`, `gemini`, `openai`, `openrouter`, `opencode`) yang membaca `cached_read_tokens` / `cachedContentTokenCount` / `completion_tokens_details.cached_tokens` dari raw response
- DB `conversations` table hanya punya kolom `input_tokens`, `output_tokens` — tidak ada kolom cache
- UI `TokenUsageIndicator.tsx` tidak menampilkan cache info
- Tidak ada native Anthropic adapter — Claude diakses via proxy (AgentRouter/OpenRouter), cache pass-through belum terbukti

PLAN-3C-D membangun **observability layer** untuk provider prompt cache. **Bukan** mengubah behavior atau memaksa cache hit — ini murni telemetry agar developer tahu apa yang benar-benar terjadi di level provider.

---

## Pembedaan Tegas

| Layer                                | Domain                             | Pengaturan                   | Diukur dari                         |
| ------------------------------------ | ---------------------------------- | ---------------------------- | ----------------------------------- |
| **MyAgent Tool Result Cache** (3C-C) | Eksekusi tool internal             | Dikontrol penuh oleh runtime | Internal counter (`exactCacheHits`) |
| **Provider Prompt Cache** (3C-D)     | Cache prefill di provider/upstream | Dikontrol oleh provider      | Raw `usage` field di response       |

Jangan campur ke satu "cache hit rate" total. Mereka beda layer, beda invalidation, beda biaya.

---

## Tujuan

1. Setiap provider response yang berisi cache telemetry → terbaca dan tersimpan
2. Untuk provider opaque (tidak return cache field) → status eksplisit `'opaque'`, **bukan** `'miss'`
3. DB punya kolom untuk audit historical cache savings
4. UI menampilkan badge yang membedakan hit/miss/opaque/unsupported
5. Tidak ada inference cache hit dari latency / prompt similarity (no guessing)

---

## Status Telemetry yang Dibedakan

```ts
type CacheTelemetryStatus =
  | 'hit' // cached_read_tokens > 0 dengan jelas
  | 'partial_hit' // cached_read_tokens > 0 tapi sebagian besar prompt masih fresh
  | 'write' // cache_creation_tokens > 0 (warming cache)
  | 'miss' // provider native return cache fields, semua 0
  | 'unsupported' // provider/model declared tidak support cache
  | 'opaque' // provider tidak return cache field (kita tidak tahu)
  | 'unknown' // error parsing response

type CacheTelemetrySource =
  | 'provider_native' // dari raw usage di response
  | 'inferred' // tidak boleh dipakai untuk MVP
  | 'unavailable' // provider opaque
```

**Aturan emas**: status `'miss'` dan `'opaque'` HARUS dibedakan. Provider yang tidak return cache field bukan berarti tidak ada cache — kita hanya tidak tahu. UI menampilkan "Cache telemetry unavailable" untuk opaque.

---

## Per-Provider Capability

Berdasarkan audit code saat ini, belum ada adapter yang ekstrak cache field. Tabel di bawah adalah target untuk implementasi 3C-D. **Wajib divalidasi via test live atau fixture sebelum di-claim.**

| Provider    | Adapter file                      | Field yang diharapkan                                                  | Status saat ini | Aksi 3C-D                                                  |
| ----------- | --------------------------------- | ---------------------------------------------------------------------- | --------------- | ---------------------------------------------------------- |
| AgentRouter | `agentrouter-provider.ts:404-407` | `usage.cache_read_input_tokens` (jika upstream pass-through Anthropic) | Tidak dibaca    | Tambah ekstraktor; default `'opaque'` jika field tidak ada |
| Gemini      | `gemini-provider.ts:265-268`      | `usageMetadata.cachedContentTokenCount`                                | Tidak dibaca    | Tambah ekstraktor untuk explicit content caching feature   |
| OpenAI      | `openai-provider.ts:209-212`      | `usage.prompt_tokens_details.cached_tokens`                            | Tidak dibaca    | Tambah ekstraktor; cek model support                       |
| OpenRouter  | `openrouter-provider.ts:259-263`  | Tergantung route upstream; varies                                      | Tidak dibaca    | Default `'opaque'`; ekstrak jika field ada                 |
| OpenCode    | `opencode-provider.ts:264-268`    | TBD — perlu test live                                                  | Tidak dibaca    | Default `'opaque'` sampai shape terbukti                   |

**Catatan**: ini bukan janji kapabilitas. 3C-D **tidak** membangun native Anthropic adapter. Native Anthropic adapter adalah scope terpisah jika di-prioritaskan.

---

## Type Extension

```ts
// providers/types.ts — extend GenerateResult.usage
export interface ProviderUsageMetrics {
  inputTokens: number
  outputTokens: number
  cachedReadTokens?: number // dari provider native
  cacheCreationTokens?: number // dari provider native
  telemetryStatus: CacheTelemetryStatus
  telemetrySource: CacheTelemetrySource
  providerLabel: string // 'gemini' / 'agentrouter' / etc.
  modelLabel: string
  route?: string // untuk OpenRouter/AgentRouter
}

export interface GenerateResult {
  text: string
  toolCalls?: ToolCall[]
  reasoning?: string
  reasoningKind?: string
  providerReasoning?: unknown
  wasStreamed?: boolean
  usage?: ProviderUsageMetrics // diganti dari struct lama
}
```

**Migration concern**: caller existing (di `step-executor.ts:185-186`, `tool-dispatch.ts`, dll.) baca `usage?.inputTokens`/`usage?.outputTokens`. Field baru optional, backward-compatible. Caller baru bisa opt-in baca `telemetryStatus`.

---

## DB Schema

Tambah kolom di `conversations` table via migration baru:

```sql
ALTER TABLE conversations ADD COLUMN cached_read_tokens INTEGER;
ALTER TABLE conversations ADD COLUMN cache_creation_tokens INTEGER;
ALTER TABLE conversations ADD COLUMN cache_telemetry_status TEXT;
ALTER TABLE conversations ADD COLUMN cache_telemetry_source TEXT;
```

Migration version: cek urutan migration terakhir di `db.ts`, gunakan version berikutnya.

Update `conversation-service.ts` untuk INSERT/UPDATE kolom baru saat persist response.

---

## UI Extension

`TokenUsageIndicator.tsx`:

- Tambah badge cache dengan status:
  - `'hit'` → ✓ Cache hit, "N tokens cached"
  - `'partial_hit'` → ◐ Partial hit
  - `'write'` → ↑ Cache warming
  - `'miss'` → ◌ Cache miss
  - `'opaque'` → "Cache telemetry unavailable"
  - `'unsupported'` → "Cache not supported"
- Tooltip detail: provider, model, route, cached tokens, savings estimate

`useSessionTokens.ts`: pastikan sessionBase calculation tidak berubah (cached tokens TIDAK dikurangi dari input — provider sudah pertimbangkan billing-wise).

---

## Acceptance Criteria

1. **Gemini call dengan cached content**: `usage.cachedReadTokens > 0`, `telemetryStatus === 'hit'`, `telemetrySource === 'provider_native'`
2. **OpenAI call dengan prompt cache**: cached_tokens ter-extract dari `prompt_tokens_details`
3. **AgentRouter tanpa cache field di response**: `telemetryStatus === 'opaque'` (BUKAN `'miss'`)
4. **AgentRouter dengan cache field**: extracted, status `'hit'`
5. **DB**: row baru tersimpan dengan 4 kolom baru terisi
6. **UI**: badge muncul dengan status yang benar untuk masing-masing provider
7. **Strict separation invariant**: TIDAK ADA increment di `ToolGovernorMetrics.exactCacheHits` saat provider cache hit. Test khusus untuk ini.
8. **No inference**: tidak ada code path yang menebak cache hit dari latency/prompt similarity. Static analysis review.
9. **Backward compat**: caller existing baca `usage.inputTokens` tetap jalan
10. **Feature flag** `PROVIDER_CACHE_TELEMETRY_ENABLED=false` → behavior identik (tidak ekstrak field baru, tidak tulis DB column)

---

## Non-Goals (untuk 3C-D)

- Tidak implementasi `cache_control` outbound markers (kirim cache directive ke provider) — itu separate phase
- Tidak build native Anthropic adapter — separate phase
- Tidak menarik kesimpulan cache hit dari latency cepat
- Tidak menarik kesimpulan cache hit dari prompt yang mirip
- Tidak menampilkan "cache hit rate %" yang gabungkan beda provider — meaningless
- Tidak menyimpulkan model/route mendukung cache hanya karena docs vendor bilang begitu — wajib dibaca dari response
- Tidak ubah runtime tool cache (3C-C)

---

## File yang Diubah

| File                                                       | Perubahan                                                         |
| ---------------------------------------------------------- | ----------------------------------------------------------------- |
| `src/main/providers/types.ts`                              | Extend `GenerateResult.usage` → `ProviderUsageMetrics` baru       |
| `src/main/providers/cache-telemetry.ts` (baru)             | Helper `extractCacheTelemetry()` per provider; default `'opaque'` |
| `src/main/providers/agentrouter-provider.ts:404-407,566`   | Wire `extractCacheTelemetry('agentrouter', rawResponse)`          |
| `src/main/providers/gemini-provider.ts:265-268`            | Wire ekstraktor untuk `cachedContentTokenCount`                   |
| `src/main/providers/openai-provider.ts:209-212`            | Wire ekstraktor untuk `prompt_tokens_details.cached_tokens`       |
| `src/main/providers/openrouter-provider.ts:259-263`        | Default `'opaque'`; ekstrak jika field ada                        |
| `src/main/providers/opencode-provider.ts:264-268`          | Default `'opaque'` (pending live test)                            |
| `src/main/db.ts`                                           | Migration baru: 4 kolom di `conversations`                        |
| `src/main/services/conversation-service.ts`                | INSERT/UPDATE 4 kolom baru                                        |
| `src/renderer/src/components/chat/TokenUsageIndicator.tsx` | Badge cache + tooltip detail                                      |
| `src/renderer/src/hooks/chat/useSessionTokens.ts`          | Optional: parse cache info dari API response                      |
| `packages/shared/src/types/ipc.d.ts`                       | Optional: extend usage type yang di-relay ke renderer             |

---

## Workflow

```text
Provider response received
  → extractCacheTelemetry(providerId, rawResponse)
    ├─ Gemini: response.usageMetadata?.cachedContentTokenCount ?? undefined
    ├─ OpenAI: response.usage?.prompt_tokens_details?.cached_tokens ?? undefined
    ├─ AgentRouter: response.usage?.cache_read_input_tokens ?? undefined
    ├─ default: undefined → status 'opaque'
    └─ status:
        - undefined → 'opaque'
        - 0 → 'miss'
        - > 0 → 'hit' (atau 'partial_hit' kalau dibawah threshold)
  → usage = { inputTokens, outputTokens, cachedReadTokens, telemetryStatus, telemetrySource, providerLabel, modelLabel, route }
  → return GenerateResult

Caller (step-executor / ipc handler)
  → persist usage ke DB (conversations row)
  → relay ke renderer via streaming chunk metadata
  → UI render badge sesuai status
```

---

## Telemetry (Namespace Terpisah)

```ts
// Namespace ketat: provider.prompt.cache.*
interface ProviderPromptCacheMetrics {
  provider: string
  model: string
  route?: string
  inputTokens: number
  cachedReadTokens?: number
  cacheCreationTokens?: number
  telemetryStatus: CacheTelemetryStatus
  telemetrySource: CacheTelemetrySource
}
```

**Tidak boleh** masuk ke `ToolGovernorMetrics`. Disimpan terpisah di `conversations` row dan per-call log.

Log line per call:

```text
[provider-cache] provider=gemini model=gemini-2.5-flash status=hit cached_read=2300 input=5800 saved≈40%
[provider-cache] provider=agentrouter model=claude-sonnet-4-5 status=opaque (no cache field in response)
```

---

## Rollback Strategy

Feature flag `PROVIDER_CACHE_TELEMETRY_ENABLED`:

- Settings key: `provider.cacheTelemetry.enabled`, default `false` saat first ship (gradual)
- Jika `false`:
  - `extractCacheTelemetry()` tidak dipanggil
  - Kolom DB baru tidak ditulis (tetap NULL)
  - UI badge tidak ditampilkan
  - Type `usage` tetap punya field optional baru tapi `undefined`

Rollback criteria:

- Provider SDK throw karena schema mismatch → emergency off
- DB migration gagal → rollback migration (separate process)
- UI render error → toggle off

---

## Risiko & Mitigasi

| Risiko                                                      | Severity     | Mitigasi                                                                                      |
| ----------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| Provider SDK shape berubah                                  | Medium       | Unit test per provider dengan fixture response (snapshot test)                                |
| `extractCacheTelemetry` throw karena unexpected field shape | Medium       | Try/catch defensive; default ke `'unknown'` jika error                                        |
| Salah klasifikasi `'opaque'` vs `'miss'`                    | High         | Test khusus per provider untuk decision boundary                                              |
| DB migration race / breaking                                | High         | Migration test; rollback plan; deploy di low-traffic window                                   |
| Pencampuran metrik tool cache & provider cache              | **Critical** | Strict namespace separation di code review; lint rule jika perlu; pengingat di file ini       |
| Provider mengubah response shape silently                   | Medium       | Periodic audit; alert kalau status `'unknown'` rate naik                                      |
| UI menampilkan misleading info (e.g. "100% cache hit")      | Medium       | Tampilkan absolute tokens, bukan persentase yang bisa misleading                              |
| User experience confusion `'opaque'` vs `'miss'`            | Medium       | Tooltip explainer; dokumentasi UI; ikon yang jelas berbeda                                    |
| Cached tokens dianggap "input savings" untuk session base   | Low          | `useSessionTokens.ts` jangan kurangi cached dari session base (provider sudah handle billing) |

---

## Verifikasi

1. `bun run typecheck`
2. `bun run build`
3. Unit test `providers/__tests__/cache-telemetry.test.ts`:
   - Fixture response per provider
   - Assert status klasifikasi benar
   - Assert tidak throw untuk unexpected shape
4. Unit test DB migration:
   - Fresh DB → migration jalan, kolom ada
   - Existing DB → migration idempotent, no data loss
5. Integration test:
   - Live call Gemini dengan cached content → status `'hit'`
   - Live call AgentRouter Claude → cek apakah cache field di-passthrough; expected `'opaque'` atau `'hit'`
6. UI test:
   - Badge render untuk masing-masing status
   - Tooltip menampilkan info benar
7. Invariant test:
   - `ToolGovernorMetrics.exactCacheHits` tidak naik karena provider cache hit
   - `ProviderPromptCacheMetrics.cachedReadTokens` tidak naik karena tool cache hit
8. Toggle off flag → behavior pre-3C-D identik

---

## Unknowns Yang Wajib Divalidasi

1. **AgentRouter response shape**: apakah benar pass-through `cache_read_input_tokens` dari upstream Anthropic? Belum ada bukti di source code. Wajib test live atau dokumentasi vendor sebelum implement extractor.
2. **Gemini SDK**: shape `usageMetadata` untuk implicit caching (vs explicit content caching). Perlu cek SDK terbaru.
3. **OpenAI model coverage**: model mana saja yang return `prompt_tokens_details.cached_tokens`. Daftar berubah seiring waktu.
4. **OpenCode**: shape response sama sekali belum diaudit. Default `'opaque'` aman.
5. **OpenRouter**: tergantung upstream provider. Mungkin perlu logika berbeda per route.

**Aksi**: implementasi default ke `'opaque'`. Untuk provider yang sudah jelas dari SDK docs (Gemini, OpenAI), implement extractor. AgentRouter dan OpenRouter wait until tested.

---

## Roadmap Setelah 3C-D

- Outbound `cache_control` markers (Anthropic direct, Gemini explicit caching) — separate phase
- Native Anthropic adapter (terlepas dari AgentRouter proxy) — separate phase
- Per-session cache savings dashboard di settings — UI extension
- Alert kalau `'unknown'` rate naik → indikasi SDK shape change
