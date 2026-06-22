# MyAgent — Implementation Roadmap & Status Tracker

> Last updated: 22 Juni 2026 (audit: 3B ✅ done, 3C-A ✅ done, 3C-B ✅ done, 3C ~65% baseline)

Dokumen ini melacak status implementasi fitur, pembagian fase pengembangan, serta referensi berkas rancangan detail (_specifications_) di MyAgent.

---

## Phase Status Overview

| Phase                | Feature                                      | Status      | Specification / Details                                                                                                                                                                                                                |
| -------------------- | -------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Phase 0A**         | Task Classification                          | ✅ DONE     | `classifyTaskIntent` & model recommendation                                                                                                                                                                                            |
| **Phase 0B**         | Model Routing by Complexity                  | ✅ DONE     | `resolveExecutionModel()`                                                                                                                                                                                                              |
| **Phase 1A**         | Worker System Prompt & Tool Subset           | ✅ DONE     | Filter `agents.tools` & system prompt builder                                                                                                                                                                                          |
| **Phase 1B**         | Dual-Perspective Review                      | ✅ DONE     | Injected in system prompt                                                                                                                                                                                                              |
| **Phase 1C**         | General Model Fallback & Health Tracker      | ✅ DONE     | `model/host-health-tracker.ts` + `llm/generator.ts` — auto failover + health recording                                                                                                                                                 |
| **Phase 2A**         | Orchestrator-Worker Sequential Pipeline      | ✅ DONE     | `multi-agent/coordinator.ts` — `OrchestratorCoordinator` + `runPipeline`                                                                                                                                                               |
| **Phase 2B**         | Parallel Worker Execution                    | ✅ DONE     | `multi-agent/worker-executor.ts` — `runMultiAgentPipelineIfEnabled`                                                                                                                                                                    |
| **Phase 3A**         | Basic Tool Call Redundancy Control           | ✅ DONE     | Absorbed into 3A2 — `skip_redundant` + hygiene layer                                                                                                                                                                                   |
| **Phase 3A2**        | Tool Governor (Foundation & Observability)   | ✅ DONE     | `governor/tool-governor.ts` — `ToolGovernorState`, `evaluateToolCall`, metrics tracking                                                                                                                                                |
| **Phase 3B**         | Tool Memory & Policy Guards                  | ✅ DONE     | Guards 1/3/4/5 ✅. Tracking fields ✅. Guard 2 overlap ratio deliberately closed (legitimate read extension pattern). Formal wrappers not needed.                                                                                      |
| **Phase 3C**         | Token Efficiency Layer (split index)         | 🟢 SPLIT    | Pecah jadi 4 sub-phase setelah architecture review. Lihat [phase-3c-token-efficiency-kv-cache.md](plans/phase-3c-token-efficiency-kv-cache.md) sebagai index                                                                           |
| **Phase 3C-A**       | Compact Tool Result (deterministic per-tool) | ✅ DONE     | MVP #1. [phase-3c-a-compact-tool-result.md](plans/phase-3c-a-compact-tool-result.md)                                                                                                                                                   |
| **Phase 3C-B**       | Priority-aware Trimming + Content-hash Dedup | ✅ DONE     | MVP #1 (paralel 3C-A). [phase-3c-b-priority-aware-trimming.md](plans/phase-3c-b-priority-aware-trimming.md)                                                                                                                            |
| **Phase 3C-C**       | Safe Exact Tool Cache + Typed Runtime Facts  | 📋 PLANNING | Setelah Wave 1 stabil. [phase-3c-c-safe-cache-typed-facts.md](plans/phase-3c-c-safe-cache-typed-facts.md)                                                                                                                              |
| **Phase 3C-D**       | Provider Prompt Cache Telemetry              | 📋 PLANNING | Independen — observability layer. [phase-3c-d-provider-kv-telemetry.md](plans/phase-3c-d-provider-kv-telemetry.md)                                                                                                                     |
| **Phase 3D**         | Git Verification Governor                    | ✅ DONE     | Commit `318c5b3` — `gitShow`/`gitCompare` tools, dynamic tool exposure via `GIT_MUTATION_VERIFICATION_TOOL_NAMES`, `hasReadOnlyGitIntent()`, system prompt guidance. Pendekatan: tool exposure + prompt, bukan separate governor file. |
| **Phase 4**          | Tool Call Orchestration                      | 📋 PLANNING | [phase-4-tool-call-orchestration.md](plans/phase-4-tool-call-orchestration.md)                                                                                                                                                         |
| **Artifact System**  | Rich Preview Sidebar                         | 📋 PLANNING | [artifact-system.md](plans/artifact-system.md)                                                                                                                                                                                         |
| **Ask & Debug Mode** | Ask/Debug Modes                              | 📋 PLANNING | [ask-debug-mode.md](plans/ask-debug-mode.md)                                                                                                                                                                                           |
| **Vision**           | Vision Fallback & Memory Optimization        | ✅ DONE     | Disk storage, hash description cache, image canvas compression                                                                                                                                                                         |

---

## Completed Phases

### 1. Task Classification & Model Routing (Phase 0A & 0B)

✅ **Selesai.** Sistem sudah bisa mengklasifikasikan intent task dan memilih model yang sesuai berdasarkan kompleksitas.

- **File Kunci**: `runtime/model-routing.ts`, `model/capabilities.ts`
- **Fitur**:
  - `classifyTaskIntent()` — mengklasifikasikan prompt ke tipe task
  - `resolveExecutionModel()` — memilih model berdasarkan kompleksitas
  - `TaskType` — enum tipe task (simple_question, targeted_edit, large_refactor, codebase_analysis, explicit_audit)

---

### 2. Multi-Agent & Worker Foundation (Phase 1A & 1B)

✅ **Selesai.** Sistem prompt worker dan dual-perspective review sudah diimplementasikan.

- **File Kunci**: `services/system-prompt-service.ts`
- **Fitur**:
  - `buildSystemPrompt()` — membangun system prompt dengan tool subset
  - Dual-perspective review (coder + research) di-inject ke system prompt

---

### 3. General Model Fallback & Health Tracker (Phase 1C)

✅ **Selesai.** Auto failover dan health tracking host API sudah berfungsi.

- **File Kunci**: `model/host-health-tracker.ts`, `llm/generator.ts`, `llm/index.ts`
- **Fitur**:
  - `HostHealthTracker` — melacak durasi (5 terakhir) dan sukses/gagal (10 terakhir) per host
  - `recordCall()` / `isHealthy()` / `getHostHealthReport()` — API lengkap
  - `generateWithFallback()` — generator dengan logging lifecycle dan dukungan availableModels
  - Terintegrasi: `generator.ts` sudah import `hostHealthTracker` dari `../model`

---

### 4. Orchestrator-Worker Sequential Pipeline (Phase 2A)

✅ **Selesai.** Task decomposition dan eksekusi worker sequential sudah berfungsi.

- **File Kunci**: `multi-agent/coordinator.ts`, `multi-agent/index.ts`
- **Fitur**:
  - `OrchestratorCoordinator` class dengan `runPipeline()` — decomposisi task → eksekusi subtask
  - `getGeneralFallbackModelAndProvider()` — fallback model untuk planner decomposition
  - `isTaskComplex()` — deteksi task kompleks untuk multi-agent
  - `parseSubtasks()` — 3-layer parsing (strict JSON → regex → fallback)
  - Subtask decomposition via planner system prompt
  - Logging ke `orchestration_logs` dan `execution_runs`
  - Fallback graceful ke single-agent mode jika decomposisi gagal

---

### 5. Parallel Worker Execution (Phase 2B)

✅ **Selesai.** Pipeline multi-agent dengan dukungan worker execution sudah berfungsi.

- **File Kunci**: `multi-agent/worker-executor.ts`
- **Fitur**:
  - `runMultiAgentPipelineIfEnabled()` — menjalankan pipeline orchestrator-worker
  - Integrasi penuh dengan tool governor, focused root, dan coverage tracking

---

### 6. Basic Tool Call Redundancy Control (Phase 3A)

✅ **Selesai.** Redundansi dasar sudah ditangani, dilebur ke dalam Tool Governor (3A2).

- **File Kunci**: `governor/tool-governor.ts`, `governor/tool-hygiene.ts`
- **Fitur**:
  - Exact duplicate detection (`skip_redundant`)
  - Search deduplication (`findRedundantSearch`, `findSufficientFileSearch`)
  - ListFiles coverage checking (`evaluateListFilesCoverage`)

---

### 7. Tool Governor Foundation & Observability (Phase 3A2)

✅ **Selesai.** Runtime boundary untuk policy evaluation dengan metrik penuh.

- **File Kunci**: `governor/tool-governor.ts`, `governor/index.ts`
- **Fitur**:
  - `ToolGovernorState` — mode, taskType, metrics, progress tracking
  - `ToolGovernorDecision` — action (allow/skip_redundant/defer/replace/force_synthesis)
  - `ToolGovernorMetrics` — visibleTools, requestedCalls, executedCalls, skippedCalls, estimatedTokensSaved, cacheHits, progressEvents, dll.
  - `evaluateToolCall()` — evaluasi kebijakan sebelum eksekusi tool
  - `evaluateArchitectureSupportingRead()` — batasi eksplorasi arsitektur pendukung
  - Read budget reservation untuk write phase
  - Reflection gate — trigger refleksi setelah ambang batas tertentu
  - Stage 1 hardening — migrasi legacy capability names, write capability validation

---

---

### 8. Git Verification Governor (Phase 3D)

✅ **Selesai.** Verifikasi perubahan berbasis Git diimplementasikan via commit `318c5b3` dengan pendekatan tool exposure + system prompt guidance.

- **File Kunci**: `tools/git-tools.ts`, `execution/tools-resolver.ts`, `services/system-prompt-service.ts`
- **Fitur**:
  - `gitShow` + `gitCompare` tools — query commit history dan compare refs/paths
  - `GIT_MUTATION_VERIFICATION_TOOL_NAMES` — expose `['gitStatus', 'gitDiff', 'gitCompare']` otomatis untuk mutation tasks
  - `hasReadOnlyGitIntent()` — deteksi prompt yang butuh git inspection
  - `resolveDynamicGitToolNames()` — dynamic tool exposure berdasarkan prompt + taskType
  - `requiresWorkspaceMutation()` — cek apakah taskType perlu verification tools
  - System prompt guidance — instruksi cheap-first: `gitStatus` → `gitDiff(name-status)` → `gitDiff(stat)` → `gitCompare`
  - `total_tool_limit` stoppedReason — budget-aware stop di finalizer
- **Catatan**: Pendekatan berbeda dari plan awal — tidak ada `verification-governor.ts` terpisah; logic didistribusikan ke `tools-resolver.ts` + `system-prompt-service.ts`. `VerificationSummary` type tidak diimplementasikan; model menghasilkan summary sendiri berdasarkan system prompt.

---

### 9. Tool Memory & Policy Guards (Phase 3B)

✅ **Selesai.** Semua guard fungsional sudah diimplementasikan. Formal class/type wrappers ditutup sebagai "deliberately not needed."

- **File Kunci**: `governor/tool-hygiene.ts`, `governor/tool-governor.ts`, `execution/tool-dispatch.ts`, `runtime/context.ts`
- **Fitur**:
  - Guard 1: Exact Duplicate Guard — `executedToolCalls` dedup di `tool-dispatch.ts`
  - Guard 2: Closed — containment check di `tool-governor.ts` sudah sufficient; partial overlap adalah legitimate read extension pattern
  - Guard 3: Search Repetition Guard — `findRedundantSearch`, `findSufficientFileSearch`, `evaluateListFilesCoverage` di `tool-hygiene.ts`
  - Guard 4: Post-Write Verify Guard — `tool-governor.ts` lines 474-533
  - Guard 5: Write Retry Guard — per-file write budget di `tool-dispatch.ts` lines 876-904
  - Tracking fields: `readRangeHistory`, `fullReadHistory`, `writeHistory`, `locatedTargets`, `searchHistory` di `runtime/context.ts`
  - Feedback: `skipDecision()` dengan `reason` + `message` preskriptif

**Referensi:** [phase-3b-tool-memory-policy-guards.md](plans/phase-3b-tool-memory-policy-guards.md)

---

## Partially Completed Phases

### 10. Token Efficiency Layer (Phase 3C — Split) — 🟢 SPLIT, baseline ~35%

Phase 3C original di-split menjadi 4 sub-phase setelah architecture review (22 Juni 2026). Plan original mencampur 4 concern yang berbeda layer dan invalidation, sehingga rentan eksekusi.

**Apa yang sudah jadi (baseline pre-3C):**

- ✅ `budget/message-budget.ts` — `trimMessagesToBudget()`, `pruneOlderToolResults()` (truncate ke 1000 chars)
- ✅ `budget/message-budget.ts` — `pruneOlderToolCallArgs()` — kompres args write lama
- ✅ `budget/web-budget.ts` — web research deduplication, query/URL normalization
- ✅ `runtime/context.ts` — `readRangeHistory`, `writeHistory` tersedia untuk smart trimming
- ✅ `governor/tool-governor.ts` — metrics `rawResultBytes`, `contextResultBytes`, `estimatedTokensSaved`

**Sub-phases:**

| Sub-phase                                             | Status      | Prioritas                   | Referensi                                                                            |
| ----------------------------------------------------- | ----------- | --------------------------- | ------------------------------------------------------------------------------------ |
| **3C-A** Compact Tool Result (deterministic per-tool) | ✅ DONE     | **MVP #1**                  | [phase-3c-a-compact-tool-result.md](plans/phase-3c-a-compact-tool-result.md)         |
| **3C-B** Priority-aware Trimming + Content-hash Dedup | ✅ DONE     | **MVP #1** (paralel 3C-A)   | [phase-3c-b-priority-aware-trimming.md](plans/phase-3c-b-priority-aware-trimming.md) |
| **3C-C** Safe Exact Tool Cache + Typed Runtime Facts  | 📋 PLANNING | Wave 2 (setelah MVP stabil) | [phase-3c-c-safe-cache-typed-facts.md](plans/phase-3c-c-safe-cache-typed-facts.md)   |
| **3C-D** Provider Prompt Cache Telemetry              | 📋 PLANNING | Wave 3 (independen)         | [phase-3c-d-provider-kv-telemetry.md](plans/phase-3c-d-provider-kv-telemetry.md)     |

**Konsep yang DITOLAK** (tidak akan diimplementasi):

- ❌ Semantic KV Cache bebas → diganti dengan Typed Runtime Facts (kind terbatas) di 3C-C
- ❌ Result reference (`tr_xxx`) sebagai placeholder ke model → `_tr` internal-only untuk audit
- ❌ Single "cache hit rate" yang gabung tool + provider cache → dua namespace metric terpisah
- ❌ LLM-based summarization untuk compaction → deterministic formatter only

**Referensi index:** [phase-3c-token-efficiency-kv-cache.md](plans/phase-3c-token-efficiency-kv-cache.md)

---

## Planned Features

### 11. Tool Call Orchestration (Phase 4) — 📋 PLANNING

Orkestrasi tool call penuh dengan pipeline discover → inspect → patch → done.

**Referensi:** [phase-4-tool-call-orchestration.md](plans/phase-4-tool-call-orchestration.md)

---

### 12. Artifact System (Rich Preview Sidebar)

Visualisasi pratinjau kaya untuk dokumen plans, markdown, patch, dan lainnya di sidebar.

**Referensi:** [artifact-system.md](plans/artifact-system.md)

---

### 13. Ask Mode & Debug Mode

- **Ask Mode**: Filter read-only tool untuk mode konsultasi
- **Debug Mode**: Hypothesis-driven debug loops dengan instrumentation injection & auto-cleanup

**Referensi:** [ask-debug-mode.md](plans/ask-debug-mode.md)

---

## Vision Fallback & Memory Optimization

✅ **Selesai.** Fitur pendukung vision model.

- Disk storage untuk cache deskripsi gambar
- Hash description cache
- Image canvas compression

---
