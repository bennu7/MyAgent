# PLAN-3C: Token Efficiency Layer And KV-Style Tool Cache

Dokumen ini mencatat fase optimasi token sebelum masuk ke orchestration. Fokusnya adalah mengurangi token context dari hasil tool, bukan hanya mengurangi jumlah tool call.

Status audit source saat plan dibuat: hasil tool saat ini hanya melalui trimming umum (`tokenManager.trimToolResult` atau RouterGW sanitizer). Belum ada compact result format per tool, result reference, raw-result store, semantic KV-style cache, atau trimming berbasis fakta penting. PLAN-3C menjadi fase wajib sebelum tool-call orchestration.

---

## Tujuan

Membangun lapisan token efficiency agar agent lebih hemat biaya ketika melakukan search, read, edit, dan reasoning lintas step.

Fase ini dilakukan sebelum light/full orchestration karena orchestration akan jauh lebih efektif jika runtime sudah memiliki:

- result cache,
- compact summaries,
- result references,
- semantic facts,
- smarter message trimming.

---

## Kenapa Fase Ini Penting

Mengurangi jumlah tool call saja belum cukup. Satu call `readFileLines` atau `searchCode` bisa menghasilkan output besar dan masuk ke context. Jika output besar diulang, cost token tetap tinggi meskipun call count turun.

Masalah utama:

- hasil search/read besar masuk ke message history,
- hasil tool yang sama dikirim ulang,
- output lama tetap ada walau sudah diringkas,
- model membaca ulang informasi yang sebenarnya sudah diketahui,
- trimming context belum memprioritaskan fakta penting.

---

## Konsep Utama

### 1. Tool Result Cache

Jika tool call sama atau setara dipanggil lagi, runtime tidak perlu menjalankan tool asli dan tidak perlu mengirim output besar ulang.

Output ke model cukup:

```text
Cached result tr_123: target found at src/foo.ts:42. Use this location; do not search again.
```

Internal runtime tetap menyimpan raw result jika diperlukan.

---

### 2. Compact Tool Result

Setiap hasil tool besar disimpan dalam dua bentuk:

```text
raw result      -> disimpan internal, tidak selalu masuk context
compact result  -> dikirim ke model
```

Contoh compact result untuk `grepFile`:

```json
{
  "summary": "Found 2 matches for PROCESSING_TIMEOUT in src/main/config.ts.",
  "matches": [
    { "path": "src/main/config.ts", "line": 42, "preview": "const PROCESSING_TIMEOUT = 30000" }
  ],
  "recommendedNextAction": "Read lines 35-50 only if you need edit context."
}
```

---

### 3. Result Reference

Alih-alih mengulang output panjang, model diberi pointer:

```text
resultRef: tr_123
```

Reference ini bisa dipakai dalam feedback berikutnya:

```text
Use cached result tr_123. Relevant location: src/main/config.ts:42.
```

---

### 4. Semantic KV Cache

KV cache di sini bukan KV cache internal LLM provider. Ini adalah cache aplikasi untuk tool knowledge.

Key dibuat dari makna, bukan hanya exact args.

Contoh exact key:

```text
grepFile|path=src/app.ts|pattern=PROCESSING_TIMEOUT
readFileLines|path=src/app.ts|range=100-140
searchCode|dir=src|pattern=PROCESSING_TIMEOUT
```

Contoh semantic key:

```text
fact:file_target|symbol=PROCESSING_TIMEOUT|path=src/main/config.ts
fact:read_context|path=src/main/config.ts|covered=35-50
fact:edit_success|path=src/main/config.ts|old_hash=abc|new_hash=def
```

---

## Arsitektur Data

### ToolResultCache

```ts
interface ToolResultCache {
  exact: Map<string, ToolResultSnapshot>
  semantic: Map<string, SemanticFact>
  refs: Map<string, ToolResultSnapshot>
}
```

### SemanticFact

```ts
interface SemanticFact {
  key: string
  kind: 'target_location' | 'read_context' | 'edit_success' | 'search_result' | 'diagnostic'
  confidence: 'low' | 'medium' | 'high'
  value: unknown
  sourceRefs: string[]
  createdAt: number
  lastUsedAt?: number
}
```

### CompactToolResult

```ts
interface CompactToolResult {
  ref: string
  summary: string
  facts: string[]
  relevantFiles?: string[]
  relevantLines?: Array<{ path: string; line: number }>
  recommendedNextAction?: string
  omittedRawOutput?: boolean
  rawTokenEstimate?: number
  compactTokenEstimate?: number
}
```

---

## Compaction Rules Per Tool

### searchCode

Raw output sering besar. Compact menjadi:

- total match count,
- daftar top files,
- top line previews,
- apakah output truncated,
- recommended next action.

Policy:

- Jangan kirim semua matches jika terlalu banyak.
- Maksimal top 5 file relevan.
- Maksimal 1-3 preview per file.

---

### grepFile

Compact menjadi:

- line number,
- snippet pendek,
- surrounding context minimal dari hasil grep,
- recommended `readFileLines` range jika perlu.

Policy:

- Jika match sudah cukup untuk patch, sarankan langsung patch.
- Jika perlu konteks, sarankan range kecil.

---

### readFileLines

Compact menjadi:

- hanya snippet relevan,
- line range covered,
- key facts,
- note kalau raw lines disimpan internal.

Policy:

- Jika request membaca >80 lines, pertimbangkan compact summary.
- Jika target line diketahui, auto-recommend window 20-40 lines.
- Jangan kirim ulang range yang sudah pernah dibaca.

---

### patchFile/editFile/createFile

Compact menjadi:

- success/failure,
- file path,
- operation type,
- changed area jika tersedia,
- no auto verify recommendation.

Policy:

- Jika success, simpan `edit_success` semantic fact.
- Jika failure, simpan failure reason dan block retry dengan args sama.

---

## Smart Message Trimming

Message trimming harus lebih sadar struktur.

Prioritas keep:

1. user request terbaru,
2. system/developer constraints,
3. successful write result terbaru,
4. located target facts,
5. active compact summaries,
6. unresolved errors/warnings.

Prioritas compact/drop:

1. raw search outputs lama,
2. raw read outputs yang sudah punya compact summary,
3. duplicate tool warnings lama,
4. failed search attempts yang sudah tidak relevan,
5. verbose terminal output lama.

---

## Token Budget Metrics

Tambahkan metrik sederhana agar improvement bisa diukur.

```ts
interface ToolTokenMetrics {
  rawTokenEstimate: number
  compactTokenEstimate: number
  savedTokenEstimate: number
  cacheHits: number
  cacheMisses: number
  duplicateSkips: number
  compactedResults: number
}
```

Log minimal:

```text
[tool-cache] hit grepFile src/foo.ts PROCESSING_TIMEOUT saved~1200 tokens
[tool-compact] readFileLines src/foo.ts:1-180 compacted 180 lines -> 12 facts saved~3500 tokens
```

---

## Alur Eksekusi

```mermaid
flowchart TD
  call["Incoming tool call"] --> normalize["Normalize args"]
  normalize --> key["Build exact and semantic keys"]
  key --> hit{"Cache hit?"}
  hit -->|Yes| cached["Return compact cached result"]
  hit -->|No| execute["Execute real tool"]
  execute --> raw["Store raw result internally"]
  raw --> compact["Create compact summary"]
  compact --> facts["Extract semantic facts"]
  facts --> save["Save cache entries"]
  save --> model["Send compact result to model"]
  cached --> model
```

---

## Acceptance Criteria

- Tool result cache bisa mengembalikan compact cached result tanpa menjalankan tool asli.
- Hasil besar dari `searchCode`, `grepFile`, dan `readFileLines` dikompak sebelum masuk context jika melewati threshold.
- Runtime menyimpan result references seperti `tr_123`.
- Semantic facts untuk target location, read context, dan edit success tersedia di memory.
- Message trimming memprioritaskan fakta penting dibanding raw output lama.
- Ada metrics sederhana untuk cache hit, compaction, dan estimasi token saved.

---

## Non-Goals

Fase ini tidak mengimplementasikan:

- forced workflow phase,
- full planner,
- state machine,
- edit transaction,
- multi-agent orchestration.

Fitur tersebut baru masuk setelah token efficiency layer stabil.

---

## Roadmap Setelah PLAN-3C

Setelah PLAN-3C stabil, lanjut ke fase berikutnya:

1. Light ordering rules:
   - prefer `grepFile -> readFileLines -> patchFile`, tetapi belum dipaksa keras.
2. Light orchestration:
   - dispatcher memberi saran urutan dan bisa reorder call sederhana.
3. Full orchestration:
   - planner,
   - state machine,
   - edit transaction,
   - forced phase `discover -> inspect -> patch -> done`.
