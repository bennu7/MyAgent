# PLAN-4: Tool Call Orchestration

> Runtime integration now uses the Tool Governor boundary documented in
> [`tool-governor.md`](./tool-governor.md). PLAN-4 remains the orchestration
> stage built on top of that boundary.

Dokumen ini mencatat fase orchestration untuk tool calls. Fase ini sengaja ditempatkan setelah PLAN-3A, PLAN-3B, dan PLAN-3C agar runtime sudah memiliki fondasi basic redundancy control, tool memory, policy guards, token compaction, dan KV-style cache sebelum workflow mulai diatur lebih ketat.

---

## Prasyarat

PLAN-4 tidak boleh dimulai sebelum fondasi berikut stabil:

- PLAN-3A: duplicate, repeated search, overlapping read, dan unnecessary verify sudah terkendali.
- PLAN-3B: tool memory dan policy guards tersedia di runtime.
- PLAN-3C: compact tool results, result refs, semantic facts, dan KV-style cache tersedia.

Alasannya: orchestration tanpa memory dan cache akan terlalu kaku, sulit debug, dan belum tentu menurunkan token cost. Orchestration harus memakai fakta yang sudah dikumpulkan oleh layer sebelumnya, bukan menggantikan layer tersebut.

---

## Tujuan

Membuat runtime mampu mengatur urutan tool calls secara ringan hingga bertahap menjadi workflow-aware.

Fokus utama:

- mengurangi inkonsistensi urutan manipulasi data,
- mencegah model lompat-lompat antara search/read/edit tanpa alasan,
- memastikan edit file punya konteks cukup sebelum patch,
- menggunakan cache/facts dari Phase 3 untuk mengganti tool call yang tidak perlu,
- tetap menjaga fleksibilitas untuk task non-edit.

---

## Non-Goals Awal

PLAN-4 tidak langsung membangun full autonomous planner yang kompleks.

Yang tidak dilakukan di awal:

- memaksa semua task masuk state machine,
- mengubah semua tool call menjadi transaction,
- reorder agresif semua tool call,
- mengambil keputusan domain bisnis tanpa model,
- menghapus kemampuan model untuk meminta tool tambahan jika ada alasan valid.

---

## Konsep Arsitektur

### 1. ToolCallOrchestrator

Komponen baru yang duduk sebelum dispatcher mengeksekusi tool.

```text
raw model tool calls
-> hygiene guards from Phase 3
-> token/cache layer from Phase 3C
-> ToolCallOrchestrator
-> dispatch allowed/replaced/deferred tool calls
```

Tanggung jawab:

- membaca `AgentToolMemory`,
- membaca semantic facts/cache,
- menentukan workflow phase ringan,
- memutuskan allow/skip/defer/replace,
- memberi feedback preskriptif ke model.

---

### 2. WorkflowPhase

Phase digunakan untuk membantu runtime memahami posisi task saat ini.

```ts
type WorkflowPhase = 'unknown' | 'discover' | 'inspect' | 'apply' | 'verify_optional' | 'synthesize'
```

Makna phase:

| Phase             | Makna                                               |
| ----------------- | --------------------------------------------------- |
| `unknown`         | Runtime belum tahu jenis workflow.                  |
| `discover`        | Cari target file/symbol/pattern.                    |
| `inspect`         | Baca konteks minimal yang diperlukan.               |
| `apply`           | Lakukan patch/write.                                |
| `verify_optional` | Verifikasi hanya jika user minta atau write ambigu. |
| `synthesize`      | Berhenti tool call dan jawab user.                  |

---

### 3. EditWorkflowState

State per file untuk task edit.

```ts
interface EditWorkflowState {
  path: string
  phase: WorkflowPhase
  locatedTargets: Array<{ line?: number; pattern?: string; sourceRef: string }>
  inspectedRanges: Array<{ startLine: number; endLine: number; sourceRef: string }>
  pendingChanges: Array<{ kind: 'patch' | 'edit'; description: string }>
  appliedChanges: Array<{ toolName: string; resultRef: string; success: boolean }>
  verificationRequired: boolean
  completed: boolean
}
```

State ini tidak harus sempurna di awal. Versi pertama cukup melacak:

- file target sudah ditemukan atau belum,
- konteks sudah dibaca atau belum,
- write sudah sukses atau belum,
- apakah user meminta verifikasi.

---

## Orchestration Decisions

```ts
type OrchestrationDecision =
  | { action: 'allow' }
  | { action: 'skip_cached'; resultRef: string; message: string }
  | { action: 'skip_redundant'; message: string }
  | { action: 'defer'; message: string; recommendedNextAction: string }
  | { action: 'replace'; replacementToolCall: ToolCall; message: string }
  | { action: 'force_synthesis'; message: string }
```

Makna:

| Action            | Kapan digunakan                                      |
| ----------------- | ---------------------------------------------------- |
| `allow`           | Tool call valid untuk phase saat ini.                |
| `skip_cached`     | Informasi sudah ada di cache/facts.                  |
| `skip_redundant`  | Tool call tidak memberi informasi baru.              |
| `defer`           | Tool call mungkin valid nanti, tapi belum waktunya.  |
| `replace`         | Tool call terlalu broad, diganti versi lebih sempit. |
| `force_synthesis` | Workflow sudah selesai atau budget hampir habis.     |

---

## Policy Awal Untuk Targeted Edit

### Ideal Flow

```text
discover -> inspect -> apply -> synthesize
```

### Allowed Examples

```text
grepFile -> readFileLines -> patchFile -> final
searchCode -> grepFile -> readFileLines -> patchFile -> final
getFileOutline -> grepFile -> readFileLines -> patchFile -> final
```

### Blocked Or Replaced Examples

| Model meminta           | Kondisi                                  | Action                                 |
| ----------------------- | ---------------------------------------- | -------------------------------------- |
| `searchCode` broad      | Target sudah ditemukan                   | `skip_cached` atau `skip_redundant`    |
| `readFile` full file    | Target line sudah diketahui              | `replace` dengan `readFileLines` kecil |
| `readFileLines` overlap | Range sudah dibaca                       | `skip_cached`                          |
| `patchFile`             | Belum ada konteks target                 | `defer` ke `grepFile/readFileLines`    |
| `grepFile` verify       | Patch sukses dan user tidak minta verify | `force_synthesis`                      |
| `patchFile` ulang       | Same old_str/path sudah gagal/sukses     | `skip_redundant`                       |

---

## Policy Untuk Multi-File Edit

Tujuan multi-file edit adalah menghindari pola boros:

```text
file A: search -> read -> patch -> verify
file B: search -> read -> patch -> verify
file C: search -> read -> patch -> verify
```

Flow yang disarankan:

```text
batch discover all targets
-> batch inspect minimal ranges
-> batch apply patches
-> synthesize
```

Rules awal:

- Jika model sudah tahu daftar file target, jangan broad search ulang.
- Jika beberapa target ada di file berbeda, izinkan parallel grep/read yang tidak overlap.
- Jika patch sukses di beberapa file, jangan verify satu per satu kecuali user minta.
- Jika ada file gagal patch, lanjutkan file lain lalu laporkan failure spesifik.

---

## Rollout Strategy

### Stage 1: Passive Mode

Orchestrator hanya mencatat keputusan yang akan diambil, tetapi tidak memblokir.

Log contoh:

```text
[orchestrator:passive] would replace readFile(src/foo.ts) with readFileLines(src/foo.ts:35-55)
```

Tujuan:

- mengukur false positive,
- melihat pola tool call model,
- mengumpulkan metrics sebelum enforcement.

---

### Stage 2: Soft Guard Mode

Orchestrator mulai memblokir kasus paling aman:

- exact cached duplicate,
- read range fully overlap,
- broad search setelah target high-confidence ditemukan,
- verify setelah write success tanpa permintaan user.

---

### Stage 3: Replace Mode

Orchestrator boleh mengganti tool call dengan versi lebih hemat.

Contoh:

```text
readFile(path="src/foo.ts")
```

Diganti menjadi:

```text
readFileLines(path="src/foo.ts", startLine=35, endLine=55)
```

Syarat:

- target line high-confidence tersedia,
- file tidak kecil sekali,
- user tidak eksplisit meminta full file.

---

### Stage 4: Workflow Phase Mode

Runtime mulai memakai phase ringan:

- `discover`: allow search/grep/list/outline.
- `inspect`: allow targeted read.
- `apply`: allow write tools.
- `verify_optional`: allow verify hanya jika flag aktif.
- `synthesize`: block tool calls dan minta final answer.

---

### Stage 5: Transaction-Style Edits

Setelah stage sebelumnya stabil, edit bisa diperlakukan sebagai transaction ringan:

- kumpulkan semua intended changes per file,
- apply maksimal 1-2 write ops per file,
- catat success/failure,
- jangan retry blind,
- synthesize hasil akhir.

Ini masih bukan full autonomous planner, tetapi sudah cukup untuk menstabilkan manipulasi data.

---

## Metrics

Tambahkan metrics untuk membuktikan orchestration membantu, bukan hanya menambah kompleksitas.

```ts
interface OrchestrationMetrics {
  decisions: number
  allowed: number
  skippedCached: number
  skippedRedundant: number
  deferred: number
  replaced: number
  forcedSynthesis: number
  estimatedToolCallsSaved: number
  estimatedTokensSaved: number
  falsePositiveOverrides: number
}
```

Log contoh:

```text
[orchestrator] skip_cached grepFile pattern=PROCESSING_TIMEOUT ref=tr_123 saved~900 tokens
[orchestrator] replace readFile src/foo.ts -> readFileLines 35-55 saved~4200 tokens
[orchestrator] force_synthesis patch success on src/foo.ts; verification not requested
```

---

## Integration Points

Kemungkinan file:

- `src/main/agent/tool-call-orchestrator.ts` [NEW]
- `src/main/agent/tool-call-hygiene.ts` [from PLAN-3A/3B]
- `src/main/agent/tool-result-cache.ts` [from PLAN-3C]
- `src/main/agent/agent-tool-dispatch.ts`
- `src/main/agent/agent-executor-context.ts`

Urutan integrasi:

```text
agent-runtime receives model response
-> dedupe same-response calls
-> dispatchToolCalls
-> hygiene guards
-> token/cache lookup
-> orchestration decision
-> execute allowed/replaced calls
-> record memory/cache/facts
-> return compact results
```

---

## Failure Modes Yang Harus Diwaspadai

### 1. Terlalu Kaku

Risiko:

- model tidak bisa eksplorasi saat task memang ambigu.

Mitigasi:

- gunakan confidence level,
- mulai dari passive/soft guard,
- allow override saat user eksplisit meminta.

---

### 2. Salah Replace Tool Call

Risiko:

- runtime mengganti `readFile` menjadi range terlalu sempit.

Mitigasi:

- replace hanya jika located target high-confidence,
- range window cukup longgar,
- fallback allow jika user meminta full context.

---

### 3. Cache/Facts Kadaluarsa

Risiko:

- file berubah setelah fact dibuat.

Mitigasi:

- invalidasi facts saat write sukses pada file yang sama,
- simpan content hash jika memungkinkan,
- jangan reuse facts setelah external file mutation terdeteksi.

---

### 4. Multi-Tool Parallel Race

Risiko:

- beberapa tool call paralel membaca/menulis state yang sama.

Mitigasi:

- precompute decisions sebelum eksekusi paralel,
- write serialized per file,
- memory update atomic setelah result masuk.

---

## Acceptance Criteria

- Orchestrator tersedia minimal dalam passive mode dengan metrics.
- Soft guard bisa memblokir redundant call yang sudah aman berdasarkan Phase 3 memory/cache.
- Runtime bisa mengganti broad `readFile` menjadi targeted `readFileLines` saat target high-confidence tersedia.
- Targeted edit secara default bergerak menuju `discover -> inspect -> apply -> synthesize` tanpa memaksa semua task non-edit.
- Successful patch tidak memicu verify otomatis kecuali user meminta atau result ambigu.
- Orchestrator feedback selalu menyertakan reason, known facts/result refs, dan recommended next action.
- Ada mekanisme rollout agar enforcement bisa dinaikkan bertahap.

---

## Roadmap Setelah PLAN-4

Setelah PLAN-4 stabil, fase lanjutan bisa mencakup:

1. Full planner untuk menggabungkan tool calls sebelum dispatch.
2. Edit transaction yang lebih formal.
3. State machine per task type.
4. Cross-agent orchestration untuk planner/coder/research worker.
5. Evaluation suite untuk mengukur token saved, duplicate reduction, dan success rate edit.
