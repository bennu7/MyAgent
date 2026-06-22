# PLAN-3B: Tool Memory And Policy Guards

> **Status: ✅ DONE** — All guards implemented. Guard 2 overlap ratio deliberately closed (see note). Formal class/type wrappers not needed — context fields and `skipDecision()` are sufficient.

Dokumen ini melanjutkan PLAN-3A. Setelah duplicate yang jelas bisa dikurangi, fase ini menambahkan memory ringan dan guard policy agar agent tidak mengulang operasi yang tidak perlu.

Status audit source saat plan dibuat: struktur runtime baru menyimpan `executedToolCalls`, `duplicateToolCallCount`, `searchToolCount`, dan `webBudget`. Belum ada memory terstruktur untuk searched patterns, read ranges, located targets, edited files, result refs, atau semantic facts. PLAN-3B harus memperluas context memory tanpa langsung membangun orchestration.

---

## Tujuan

Membuat runtime memiliki ingatan terstruktur tentang tool calls yang sudah terjadi, sehingga keputusan allow/skip/warn tidak hanya berdasarkan prompt, tetapi berdasarkan state aktual.

Fase ini masih belum full orchestration. Fokusnya:

- menyimpan riwayat tool calls dalam bentuk terstruktur,
- membuat guard yang konsisten,
- memberi feedback preskriptif ke model,
- menyiapkan fondasi untuk token efficiency layer.

---

## Prinsip Desain

### 1. Memory Harus Ringan

Tool memory tidak boleh menyimpan semua raw output besar di message context.

Yang disimpan di state internal:

- fingerprint call,
- metadata hasil,
- pointer/reference ke raw result,
- ringkasan compact.

Yang dikirim ke model:

- ringkasan pendek,
- reason kenapa call di-skip,
- next action yang disarankan.

---

### 2. Guard Harus Reaktif, Bukan Orchestrator

Guard tidak mengatur seluruh workflow. Guard hanya menjawab:

```text
Apakah tool call ini boleh dieksekusi sekarang?
```

Keputusan yang mungkin:

- `allow`: tool dieksekusi normal,
- `skip_cached`: tool tidak dieksekusi, return cached compact result,
- `skip_warn`: tool tidak dieksekusi, return warning dan next action,
- `allow_with_compaction`: tool dieksekusi, tetapi output dikompak sebelum masuk context.

---

## Tool Memory Model

### AgentToolMemory ❌ (tidak diimplementasikan sebagai class)

Data memory tersebar di `AgentExecutionContext` (`runtime/context.ts`):

- ✅ `searchHistory: SearchRecord[]`
- ✅ `readRangeHistory: Array<{ path, startLine, endLine, step }>`
- ✅ `fullReadHistory: Set<string>`
- ✅ `writeHistory: Array<{ path, toolName, success, step }>`
- ✅ `locatedTargets: Map<string, Array<{ path, line, step }>>`

```ts
// Formal class ini tidak diimplementasikan — tapi semua field-nya ada di context.ts
interface AgentToolMemory {
  calls: ToolCallRecord[] // ❌ formal type
  searches: SearchRecord[] // ✅ searchHistory di context
  reads: ReadRangeRecord[] // ✅ readRangeHistory di context
  writes: WriteRecord[] // ✅ writeHistory di context
  locatedTargets: LocatedTargetRecord[] // ✅ locatedTargets di context
  resultRefs: Record<string, ToolResultSnapshot> // ❌ belum ada
}
```

### ToolCallRecord

```ts
interface ToolCallRecord {
  id: string
  toolName: string
  canonicalArgs: string
  argsHash: string
  step: number
  status: 'success' | 'failed' | 'skipped'
  resultRef?: string
  createdAt: number
}
```

### LocatedTargetRecord

```ts
interface LocatedTargetRecord {
  kind: 'pattern' | 'symbol' | 'file' | 'line'
  query: string
  normalizedQuery: string
  path: string
  line?: number
  confidence: 'low' | 'medium' | 'high'
  sourceTool: string
  sourceResultRef: string
  step: number
}
```

### ToolResultSnapshot

```ts
interface ToolResultSnapshot {
  ref: string
  toolName: string
  compactSummary: string
  rawResult?: unknown
  tokenEstimate?: number
  createdAt: number
}
```

---

## Policy Guards

### Guard 1: Exact Duplicate Guard ✅

Input: tool name, canonical args.

Rule: Jika ada successful call dengan key sama, skip. → `executedToolCalls` dedup di `execution/tool-dispatch.ts`.

---

### Guard 2: Read Range Overlap Guard ✅ CLOSED (not needed)

Input: `path`, `startLine`, `endLine`.

- ✅ Exact duplicate check — `readRangeHistory.some(past => past.startLine === startLine && past.endLine === endLine)` di `tool-dispatch.ts`
- ✅ Containment check — `startLine >= record.startLine && endLine <= record.endLine` di `tool-governor.ts`
- 🚫 Overlap ratio (80% threshold) — **deliberately not implemented**

> **Alasan ditutup**: Containment check sudah menangkap case paling umum (full re-read). Skenario partial overlap (e.g., baca 90–180 lalu 100–200) adalah **legitimate read extension** — model butuh context di lines baru (181–200). Memblokir full range dan memaksa model baca sub-range kecil justru bisa menambah tool calls. Saat AI provider membaca file secara bertahap, pola ini natural dan efisien. ROI implementasi tidak sebanding dengan risiko false positive.

---

### Guard 3: Search Repetition Guard ✅

Input: `searchCode` directory + pattern, `grepFile` path + pattern.

- ✅ `findRedundantSearch()` — same pattern + same/broader scope → skip
- ✅ `findSufficientFileSearch()` — target sudah ditemukan → skip re-search
- ✅ `evaluateListFilesCoverage()` — block listFiles jika searchCode sudah cover scope

Di `governor/tool-hygiene.ts`.

---

### Guard 4: Post-Write Verify Guard ✅

Input: read/search call after successful write.

- ✅ Blokir `readFile` re-read setelah write sukses pada file yang sama
- ✅ Blokir `readFileLines` range yang sudah dibaca setelah write
- ✅ Allow `grepFile` dengan verification pattern (export/import/interface/class)
- ✅ `fullReadHistory` untuk detect re-read pattern

Di `governor/tool-governor.ts` lines 474-533.

---

### Guard 5: Write Retry Guard ✅

Input: `patchFile`, `editFile`, `createFile`.

- ✅ Per-file write budget (WRITE_OPS_PER_FILE_LIMIT) — blokir jika file sudah diedit terlalu banyak kali
- ✅ Warning message ke model saat budget habis

Di `execution/tool-dispatch.ts` lines 876-904.

---

## Feedback Format Ke Model ✅

Diimplementasikan via `skipDecision()` dengan `reason` dan `message` preskriptif. Formal `GuardFeedback` interface tidak diperlukan — `ToolGovernorDecision` return type dari `skipDecision()` sudah sufficient sebagai kontrak.

> `resultRef` dan `knownFacts` fields (dari design awal) tidak diimplementasikan — keduanya adalah bagian dari Phase 3C (result references dan semantic facts), bukan 3B.

---

## Integrasi Dengan Dispatcher

Urutan ideal di `dispatchToolCalls`:

```text
raw tool calls from model
-> normalize args
-> evaluate hygiene guards
-> execute allowed calls
-> store memory records
-> return compact/cached/warning results
```

Pseudo-flow:

```ts
for (const toolCall of currentToolCalls) {
  const normalized = normalizeToolCall(toolCall)
  const guardDecision = evaluateToolGuards(normalized, context.toolMemory)

  if (guardDecision.decision !== 'allow') {
    toolResults.push(buildGuardToolResult(toolCall, guardDecision))
    continue
  }

  const result = await executeTool(toolCall)
  context.toolMemory.record(toolCall, result)
  toolResults.push(result)
}
```

---

## Acceptance Criteria

- Runtime menyimpan memory tool call lintas step dalam satu run.
- Guard bisa membedakan duplicate exact, search repetition, read overlap, post-write verify, dan write retry.
- Guard feedback selalu memiliki reason dan recommended next action.
- Guard tidak memblokir permintaan eksplisit dari user seperti “verify”, “cek diff”, atau “baca ulang”.
- Struktur memory bisa dipakai oleh PLAN-3C untuk caching dan compaction.

---

## Non-Goals

Fase ini tidak mengimplementasikan:

- semantic KV cache penuh,
- compaction agresif semua tool output,
- planner,
- state machine,
- edit transaction,
- multi-agent orchestration.
