# PLAN-3B: Tool Memory And Policy Guards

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

### AgentToolMemory

```ts
interface AgentToolMemory {
  calls: ToolCallRecord[]
  searches: SearchRecord[]
  reads: ReadRangeRecord[]
  writes: WriteRecord[]
  locatedTargets: LocatedTargetRecord[]
  resultRefs: Record<string, ToolResultSnapshot>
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

### Guard 1: Exact Duplicate Guard

Input:

- tool name,
- canonical args.

Rule:

- Jika ada successful call dengan key sama, skip.
- Return cached summary.

Expected output:

```json
{
  "decision": "skip_cached",
  "reason": "exact_duplicate",
  "resultRef": "tr_123",
  "message": "This tool call already ran successfully. Use cached result tr_123."
}
```

---

### Guard 2: Read Range Overlap Guard

Input:

- `path`,
- `startLine`,
- `endLine`.

Rules:

- Fully contained range: skip cached.
- Large overlap: warn and suggest narrower missing range.
- No overlap: allow.

Overlap calculation:

```ts
const overlapStart = Math.max(existing.startLine, next.startLine)
const overlapEnd = Math.min(existing.endLine, next.endLine)
const overlapSize = Math.max(0, overlapEnd - overlapStart + 1)
const nextSize = next.endLine - next.startLine + 1
const overlapRatio = overlapSize / nextSize
```

Initial threshold:

```text
overlapRatio >= 0.8 => skip/warn
```

---

### Guard 3: Search Repetition Guard

Input:

- `searchCode` directory + pattern,
- `grepFile` path + pattern.

Rules:

- Same pattern and same scope: skip cached.
- Same pattern and broader scope after located target: skip warn.
- Same pattern and narrower unexplored file: allow.
- Different pattern: allow.

---

### Guard 4: Post-Write Verify Guard

Input:

- read/search call after successful write.

Rules:

- If previous step had successful write on same file, block verification read by default.
- Allow if user explicitly asked for verification.
- Allow if write tool returned ambiguous/failure.

Need context flag:

```ts
interface RunIntentFlags {
  userRequestedVerification: boolean
  userRequestedTests: boolean
  userRequestedDiff: boolean
}
```

---

### Guard 5: Write Retry Guard

Input:

- `patchFile`, `editFile`, `createFile`.

Rules:

- Same `patchFile.old_str` + path repeated after failure: block retry unless args changed.
- Same path exceeds write budget: block.
- Same path after success: allow only if patch target is distinct and within budget.

---

## Feedback Format Ke Model

Guard feedback harus actionable.

Bad:

```text
Skipped duplicate call.
```

Good:

```text
Skipped duplicate grepFile. The target was already found at src/foo.ts:42 in result tr_123. Use that location and call readFileLines only if you need surrounding context.
```

Recommended fields:

```ts
interface GuardFeedback {
  skipped: true
  reason: string
  resultRef?: string
  knownFacts?: string[]
  recommendedNextAction: string
}
```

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
