# PLAN-11: Large File Refactor Analysis & Execution Plan

> Analisis ukuran source code dan rencana refactor bertahap untuk file-file yang
> melebihi batas maintainability di MyAgent.
>
> **Status:** In Progress — PR-1 through PR-6 complete (PR-7, PR-8 pending)
>
> **Tanggal:** 15 Juli 2026
>
> **Dibuat & dianalisa oleh:** composer-2.5
>
> **Branch saat audit:** `feat/tool-call-improvements`
>
> **Metode audit:** `find src packages -name "*.ts" -o -name "*.tsx"` + `wc -l`,
> structural grep (`function`, `class`, `ipcMain.handle`), dan inspeksi manual
> bagian krusial (terutama `tool-dispatch.ts`).

---

## 1. Ringkasan Eksekutif

Audit menemukan **18 file production ≥ 600 baris** dari total ~69.443 baris
source TypeScript. Masalah utama bukan jumlah file secara keseluruhan, melainkan
**konsentrasi tanggung jawab** di beberapa modul inti:

| Severity    | File                       | Baris   | Masalah utama                                          |
| ----------- | -------------------------- | ------- | ------------------------------------------------------ |
| 🔴 Critical | `tool-dispatch.ts`         | 1.552   | Satu fungsi `dispatchToolCalls` ~1.352 baris           |
| 🔴 Critical | `MCPToolsSettings.tsx`     | 1.305   | 6 komponen + 4 helper dalam satu file                  |
| 🟠 High     | `ipc.d.ts`                 | 963     | Interface `IpcApi` monolitik 15+ domain                |
| 🟠 High     | `db.ts`                    | 864     | 35+ migrasi SQL inline + 2 programmatic migrations     |
| 🟡 Medium   | `WorkspaceChangesPane.tsx` | 752     | 8 sub-komponen inline (sudah pernah disentuh)          |
| 🟡 Medium   | 13 file lain               | 600–882 | Masih wajar untuk domain kompleks, pecah saat disentuh |

**Yang sudah baik:** `src/main/ipc.ts` hanya **76 baris** — handler sudah
dipisah ke `src/main/ipc/*.ts`. Ini adalah **pola referensi** untuk refactor
lain.

**Rekomendasi urutan eksekusi:**

1. Quick win UI: `MCPToolsSettings` (PR-4) — risiko rendah
2. Impact terbesar runtime: `tool-dispatch` (PR-1 → PR-3) — risiko tinggi
3. DevEx infrastruktur: `ipc.d.ts`, `db.ts` (PR-5, PR-6)
4. UI consistency: `WorkspaceChangesPane`, token usage modals (PR-7, PR-8)

---

## 2. Metodologi & Threshold

### 2.1 Cara audit

```bash
# Hitung baris per file
find src packages -type f \( -name "*.ts" -o -name "*.tsx" \) \
  ! -path "*/node_modules/*" -exec wc -l {} + | sort -rn | head -40

# File ≥ 400 baris
find src packages -type f \( -name "*.ts" -o -name "*.tsx" \) \
  ! -path "*/node_modules/*" -print0 | xargs -0 wc -l | awk '$1 >= 400' | sort -rn
```

### 2.2 Threshold maintainability

| Tier     | Lines   | Tindakan                                             |
| -------- | ------- | ---------------------------------------------------- |
| Critical | ≥ 800   | Refactor prioritas tinggi — pecah sebelum fitur baru |
| High     | 600–799 | Rencanakan split; eksekusi saat file disentuh        |
| Medium   | 450–599 | Monitor; split hanya jika kompleksitas naik          |
| OK       | < 450   | Biarkan; sesuai konvensi project                     |

### 2.3 Prinsip refactor (dari `AGENTS.md`)

- **Satu PR = satu concern** — jangan campur runtime agent dengan UI settings.
- **Zero behavior change** pada PR ekstraksi — hanya pindah kode, bukan ubah logic.
- **Orchestrator tipis** — file entry max ~150–200 baris.
- **Parameter object** untuk fungsi dengan >2 argumen (terutama ekstraksi baru).
- **JSDoc Bahasa Inggris** untuk modul krusial yang diekstrak.
- **Test wajib:** `bun run typecheck && bun run test` tiap PR.

---

## 3. Daftar Lengkap File Besar (Production)

Diurutkan menurut ukuran (exclude test files dari prioritas runtime):

| #   | File                                                               | Baris | Tier     | Domain        |
| --- | ------------------------------------------------------------------ | ----- | -------- | ------------- |
| 1   | `src/main/agent/execution/tool-dispatch.ts`                        | 1.552 | Critical | Agent runtime |
| 2   | `src/renderer/src/components/settings/MCPToolsSettings.tsx`        | 1.305 | Critical | Settings UI   |
| 3   | `packages/shared/src/types/ipc.d.ts`                               | 963   | High     | IPC contracts |
| 4   | `src/renderer/src/components/settings/TokenUsageExpandedModal.tsx` | 882   | High     | Settings UI   |
| 5   | `src/main/db.ts`                                                   | 864   | High     | Database      |
| 6   | `src/renderer/src/components/shell/WorkspaceChangesPane.tsx`       | 752   | High     | Shell UI      |
| 7   | `src/main/agent/multi-agent/coordinator.ts`                        | 660   | High     | Multi-agent   |
| 8   | `src/main/tools/git-tools.ts`                                      | 648   | High     | Tools         |
| 9   | `src/renderer/src/components/settings/CustomProvidersSection.tsx`  | 646   | High     | Settings UI   |
| 10  | `src/renderer/src/components/settings/TokenUsageSettings.tsx`      | 630   | High     | Settings UI   |
| 11  | `src/main/tools/terminal/terminal-exec-handler.ts`                 | 614   | High     | Terminal      |
| 12  | `src/main/agent/execution/terminal-command-translator.ts`          | 591   | High     | Agent runtime |
| 13  | `src/main/agent/governor/tool-governor.ts`                         | 588   | High     | Governor      |
| 14  | `src/renderer/src/stores/settings-store.ts`                        | 587   | High     | State         |
| 15  | `src/main/providers/agentrouter-provider.ts`                       | 579   | Medium   | Provider      |
| 16  | `src/main/tools/mcp-agent-tools.ts`                                | 536   | Medium   | Tools         |
| 17  | `src/renderer/src/components/rich-preview/MermaidPreview.tsx`      | 524   | Medium   | Preview UI    |
| 18  | `src/main/services/conversation-service.ts`                        | 521   | Medium   | Service       |

### 3.1 Test files besar (lower priority)

| File                                                  | Baris | Catatan                                                         |
| ----------------------------------------------------- | ----- | --------------------------------------------------------------- |
| `src/main/agent/__tests__/agent-tool-hygiene.test.ts` | 1.710 | Regression suite — split per domain test jika maintenance susah |
| `src/main/tools/__tests__/filesystem-tools.test.ts`   | 733   | OK untuk integration test                                       |
| `src/main/ipc/__tests__/mcp-ipc.test.ts`              | 562   | OK                                                              |

---

## 4. Tier 1 — Critical Refactor Plans

### 4.1 `tool-dispatch.ts` (1.552 baris) — PRIORITAS #1

#### 4.1.1 Diagnosis struktural

```
tool-dispatch.ts (1552L)
├── compressArgsForDB()           ~38L
├── runConcurrentCapped()         ~17L
├── canRunToolCallInParallel()    ~19L
└── dispatchToolCalls()           ~1352L  ← 87% file
    └── executeSingle() [closure] ~900L   ← 58% file
```

`dispatchToolCalls` menangani seluruh pipeline tool execution:

```text
Preprocess
  ├── resolveToolCallFocusedPaths
  └── translateTerminalGitToolCall (terminal_exec → native git)
Persist
  └── PHASE 1: INSERT running tool_calls ke SQLite
Budget guards
  ├── Cumulative total tool limit (MAX_TOTAL_TOOL_CALLS_BY_TASK)
  ├── Per-step cap (MAX_TOOL_CALLS_PER_STEP = 6)
  ├── Write ops per file (WRITE_OPS_PER_FILE_LIMIT)
  ├── Search/read quota
  └── Web budget (seenQueries, seenUrls)
Agent config
  └── safety_mode + permissions (terminal/write/delete/web/mcp)
executeSingle [per tool call]
  ├── A. Cross-step loop detector (dedup)
  ├── B. Search/read quota
  ├── C. Write per-file budget
  ├── Worker tool whitelisting (Phase 2A)
  ├── Governor evaluation (evaluateToolCall)
  ├── Permission manager + terminal safety
  ├── MCP permission guards (Context7, dynamic MCP)
  ├── toolRegistry / mcpClientManager execution
  ├── Compaction (compactToolResult)
  ├── AgentRouter trim (trimToolResultForAgentRouter)
  └── DB update + event emit
Partition & execute
  ├── Parallel: read/filesystem (MAX_CONCURRENT_READ=8)
  ├── Parallel: web/mcp (MAX_CONCURRENT_WEB=3)
  └── Sequential: local mutations, terminal
Post-process
  ├── Per-step dropped warnings
  └── logGovernorMetrics
```

#### 4.1.2 Target struktur folder

```text
src/main/agent/execution/
├── tool-dispatch.ts              # orchestrator tipis (~120–150L)
├── tool-dispatch-types.ts        # ForcedFinalSynthesisReason, DispatchResult, PreBlockedState
├── tool-dispatch-constants.ts  # MAX_*, WRITE_TOOL_NAMES, LOCAL_MUTATION_TOOL_NAMES, DEDUP_EXEMPT
├── tool-dispatch-persist.ts      # saveRunningToolCalls(), compressArgsForDB()
├── tool-dispatch-budget.ts       # checkTotalLimit(), checkPerStepLimit(), preComputeBlockedState()
├── tool-dispatch-partition.ts    # partitionToolCalls(), runConcurrentCapped()
├── tool-dispatch-permissions.ts  # loadAgentPermissions()
└── tool-executor.ts              # executeSingleToolCall(ctx, tc, preBlocked?)
```

#### 4.1.3 Interface kontrak (draft)

```typescript
// tool-dispatch-types.ts
export type ForcedFinalSynthesisReason =
  'total_tool_limit' | 'duplicate_tool_calls' | 'web_research_complete'
// ... existing union

export interface ToolDispatchResult {
  toolResults: ToolExecutionResult[]
  toolCallsToSave: ToolCallSaveRecord[]
  forceWebSynthesis: boolean
  forcedSynthesisByWebResearch: boolean
  forceFinalSynthesis: boolean
  forcedFinalSynthesisReason?: ForcedFinalSynthesisReason
}

export interface PreBlockedToolState {
  isDuplicate: boolean
  argsString: string
  webBlocked: boolean
  quotaBlocked: boolean
  governorDecision: ToolGovernorDecision
}

// tool-executor.ts
export interface ExecuteSingleToolCallInput {
  context: AgentExecutionContext
  toolCall: ToolCall
  preBlocked?: PreBlockedToolState
  permissions: AgentPermissions
  safetyMode: string
}

export async function executeSingleToolCall(
  input: ExecuteSingleToolCallInput
): Promise<SingleToolExecutionOutcome>
```

#### 4.1.4 Urutan ekstraksi (risiko rendah → tinggi)

| Step | PR    | Ekstrak                                                    | Estimasi | Risiko        |
| ---- | ----- | ---------------------------------------------------------- | -------- | ------------- |
| 1    | PR-1  | `tool-dispatch-types.ts` + `tool-dispatch-constants.ts`    | 1–2 jam  | Minimal       |
| 2    | PR-2a | `tool-dispatch-persist.ts`                                 | 2 jam    | Rendah        |
| 3    | PR-2b | `tool-dispatch-budget.ts` + `tool-dispatch-permissions.ts` | 3 jam    | Rendah–sedang |
| 4    | PR-3a | `tool-executor.ts` — pindah closure `executeSingle`        | 1 hari   | Tinggi        |
| 5    | PR-3b | `tool-dispatch-partition.ts`                               | 3 jam    | Sedang        |
| 6    | PR-3c | `tool-dispatch.ts` orchestrator final (~150L)              | 2 jam    | Sedang        |

#### 4.1.5 Testing wajib per PR

```bash
bun run typecheck
bun run test src/main/agent/__tests__/agent-tool-hygiene.test.ts
bun run test src/main/agent/__tests__/target-coverage.test.ts
bun run test src/main/agent/governor/   # jika ada
```

Regression manual:

- Agent run dengan `readFile` + `searchCode` parallel
- `terminal_exec` → native git translation
- MCP tool call dengan server disabled
- Duplicate tool call → force synthesis
- Write budget per file exceeded

#### 4.1.6 Non-goals PR awal

- Tidak mengubah governor policy
- Tidak mengubah quota numbers
- Tidak refactor `terminal-command-translator.ts` dalam PR yang sama
- Tidak menggabungkan dengan UI refactor

---

### 4.2 `MCPToolsSettings.tsx` (1.305 baris) — PRIORITAS Quick Win

#### 4.2.1 Diagnosis struktural

| Simbol             | Baris (approx) | Peran                                              |
| ------------------ | -------------- | -------------------------------------------------- |
| `MCPToolsSettings` | 181            | Orchestrator: load servers, modal state, layout    |
| `ServerCard`       | 458            | Kartu server: toggle, tools, logs trigger          |
| `McpServerModal`   | 355            | Add/edit server form                               |
| `LogsDrawer`       | 158            | Log viewer per server                              |
| `StatusBadge`      | 59             | Status indicator                                   |
| `LogLevelBadge`    | 15             | Log level chip                                     |
| Helpers            | ~30            | `sortLogsChronological`, `formatLogsForCopy`, dll. |

#### 4.2.2 Target struktur folder

```text
src/renderer/src/components/settings/mcp/
├── MCPToolsSettings.tsx       # orchestrator (~180L)
├── McpServerCard.tsx          # ~460L → pecah lagi jika >400 setelah extract tools list
├── McpServerModal.tsx         # ~355L
├── McpLogsDrawer.tsx          # ~160L
├── McpStatusBadge.tsx         # StatusBadge + LogLevelBadge
├── mcp-log-utils.ts           # sortLogs, formatLogsForCopy, formatLogMetadata
└── mcp-constants.ts           # MANAGED_MCP_API_KEY_SERVERS, MAX_LOGS_PER_SERVER, FIRECRAWL_DEFAULT_URL
```

Import di parent settings:

```typescript
// SettingsModal.tsx atau router settings
import MCPToolsSettings from '@renderer/components/settings/mcp/MCPToolsSettings'
```

#### 4.2.3 PR plan

| PR    | Scope                                                      | Estimasi | Risiko  |
| ----- | ---------------------------------------------------------- | -------- | ------- |
| PR-4a | Extract `mcp-constants.ts`, `mcp-log-utils.ts`, badges     | 1 jam    | Minimal |
| PR-4b | Extract `McpServerCard`, `McpLogsDrawer`, `McpServerModal` | 2 jam    | Rendah  |
| PR-4c | Slim orchestrator + update imports                         | 30 menit | Minimal |

Testing:

```bash
bun run typecheck:web
# Manual: buka Settings → MCP, toggle server, buka logs, add/edit server
```

---

## 5. Tier 2 — High Priority Refactor Plans

### 5.1 `packages/shared/src/types/ipc.d.ts` (963 baris)

#### Masalah

Satu `export interface IpcApi` berisi 15+ domain nested:

- `terminal`, `agent`, `db`, `settings`, `models`, `token`, `tokenUsage`
- `project`, `dialog`, `conversation`, `chatSession`, `toolCall`
- `customModel`, `customProvider`, `workspace`, `git`, `mcp`

Setiap penambahan IPC handler memperbesar file yang sama → merge conflict tinggi.

#### Target struktur

```text
packages/shared/src/types/ipc/
├── index.d.ts              # export type IpcApi = TerminalIpc & AgentIpc & ...
├── terminal.d.ts
├── agent.d.ts
├── conversation.d.ts
├── chat-session.d.ts
├── tool-call.d.ts
├── settings.d.ts
├── models.d.ts
├── token.d.ts
├── token-usage.d.ts
├── project.d.ts
├── workspace.d.ts
├── git.d.ts
├── mcp.d.ts
├── custom-model.d.ts
├── custom-provider.d.ts
└── shared.d.ts             # WorkerResult, GeminiModel, AgentRateLimitedPayload, dll.
```

`src/preload/index.ts` tetap import dari `packages/shared/src/types/ipc` (atau
`ipc/index.d.ts`) — tidak perlu ubah call site renderer.

#### PR plan (PR-5)

1. Buat `shared.d.ts` untuk tipe payload umum
2. Ekstrak 2–3 domain per commit dalam satu PR (atau 2 PR kecil)
3. `index.d.ts` re-export intersection type
4. Verifikasi preload + satu handler per domain

```bash
bun run typecheck  # node + web
```

---

### 5.2 `src/main/db.ts` (864 baris)

#### Masalah

- `initDb()` berisi array `migrations` dengan 35+ entry SQL inline
- 2 programmatic migrations di luar array:
  - `011_legacy_chat_migration`
  - `036_seed_agentrouter_default_models`
- Sulit review diff migrasi; `db.ts` tidak fokus pada connection setup

#### Target struktur

```text
src/main/db/
├── index.ts                    # open DB, pragma, export default
├── init.ts                     # initDb() — panggil runner
├── migrations/
│   ├── runner.ts               # loop _migrations table
│   ├── registry.ts             # ordered list of migration names
│   ├── sql/
│   │   ├── 001_initial_schema.sql
│   │   ├── 002_seed_default_agents.sql
│   │   └── ... (039_seed_exa_mcp_and_logs.sql)
│   └── programmatic/
│       ├── legacy-chat-migration.ts
│       └── seed-agentrouter-models.ts
```

#### Aturan migrasi

- **Jangan ubah SQL** migrasi yang sudah pernah dijalankan di production — hanya
  pindah file.
- Nama file SQL harus match `name` di `_migrations` table.
- `runner.ts` baca file SQL by name; programmatic migrations tetap terpisah.

#### PR plan (PR-6)

| Step | Action                                                    |
| ---- | --------------------------------------------------------- |
| 1    | Extract `runner.ts` + `registry.ts` tanpa pindah SQL dulu |
| 2    | Pindah 5 migrasi pertama ke `.sql` files — verifikasi     |
| 3    | Batch sisanya (10–15 per sub-commit)                      |
| 4    | Extract programmatic migrations                           |
| 5    | `db.ts` → `db/index.ts` (~30L)                            |

Testing:

```bash
bun run typecheck:node
# Hapus DB dev (optional): rm ~/.myagent/data.db && bun run dev
# Verifikasi semua migrasi jalan dari fresh install
```

---

### 5.3 `WorkspaceChangesPane.tsx` (752 baris)

#### Masalah

8 sub-komponen inline dalam satu file:

- `ChangesEditorPicker`, `ChangeFileLabel`, `DiffGutterCell`, `DiffLineRow`
- `DiffPreview`, `LineCountBadge`, `ChangeFileRowTrailing`
- `WorkspaceChangesPane` (orchestrator ~430L)

Baru saja diperbaiki layout truncate (commit `a24b3d1`) — refactor struktural
aman dilakukan setelah stabil.

#### Target struktur

```text
src/renderer/src/components/shell/changes/
├── WorkspaceChangesPane.tsx     # orchestrator (~200L)
├── ChangesEditorPicker.tsx
├── ChangesFileRow.tsx           # button row: label + trailing meta
├── ChangesFileLabel.tsx
├── ChangesDiffPreview.tsx       # DiffPreview + DiffLineRow + DiffGutterCell
├── ChangesLineCountBadge.tsx
└── changes-kind-meta.ts         # KIND_META constant
```

Hooks yang bisa diekstrak (opsional PR-7b):

```text
src/renderer/src/hooks/shell/useWorkspaceChangesDiff.ts
  # expandedPaths, diffByPath, loadFileDiff, expandAll, collapseAll
```

---

### 5.4 Token Usage UI (`TokenUsageExpandedModal` 882L + `TokenUsageSettings` 630L)

#### Masalah

Duplikasi potensial: chart, filter periode, breakdown per model/provider.

#### Target struktur

```text
src/renderer/src/components/settings/token-usage/
├── TokenUsageSettings.tsx
├── TokenUsageExpandedModal.tsx
├── TokenUsageChart.tsx          # shared chart component
├── TokenUsageFilters.tsx
├── token-usage-formatters.ts
└── useTokenUsageData.ts         # hook untuk load + aggregate
```

---

## 6. Tier 3 — Medium Priority (Pecah Saat Disentuh)

| File                         | Baris | Saran singkat                                                                                             |
| ---------------------------- | ----- | --------------------------------------------------------------------------------------------------------- |
| `coordinator.ts`             | 660   | Extract `parseSubtasks`, `isTaskComplex` ke `coordinator-utils.ts`; class `OrchestratorCoordinator` tetap |
| `git-tools.ts`               | 648   | Split `git-tool-definitions.ts` (ToolDefinition[]) + handlers per grup                                    |
| `CustomProvidersSection.tsx` | 646   | Feature folder `custom-providers/`                                                                        |
| `terminal-exec-handler.ts`   | 614   | Extract safety classification ke modul terpisah                                                           |
| `tool-governor.ts`           | 588   | Sudah ada folder `governor/` — monitor, jangan over-split                                                 |
| `settings-store.ts`          | 587   | Zustand slices: `provider-settings-store`, `theme-settings-store`                                         |
| `agentrouter-provider.ts`    | 579   | OK — sanitize sudah di `agentrouter-sanitize.ts`                                                          |
| `ChatPanel.tsx`              | 473   | Sudah modular dengan hooks — OK                                                                           |
| `useAgentStreaming.ts`       | 483   | Extract IPC listener setup ke `useAgentStreamListeners.ts` jika >550L                                     |

---

## 7. Pola Referensi yang Sudah Ada di Project

### 7.1 Main process IPC (✅ done)

```text
src/main/ipc.ts          → 76L orchestrator
src/main/ipc/*.ts        → per-domain handlers (76L–370L)
```

### 7.2 Renderer chat (✅ done)

```text
src/renderer/src/components/chat/ChatPanel.tsx   → orchestrator tipis
src/renderer/src/hooks/chat/                     → stateful logic
src/renderer/src/types/chat.ts                   → renderer-only types
```

### 7.3 Agent governor (✅ partial)

```text
src/main/agent/governor/
├── tool-governor.ts
├── target-coverage.ts
├── focused-root.ts
└── mcp-poll-evaluator.ts
```

Refactor baru harus **meniru pola ini**, bukan menciptakan pola baru.

---

## 8. PR DAG — Urutan Eksekusi Recommended

```mermaid
flowchart TD
    subgraph quickWins [Quick Wins - Low Risk]
        PR4[PR-4: settings/mcp/ split]
        PR7[PR-7: shell/changes/ split]
    end

    subgraph runtime [Runtime Critical]
        PR1[PR-1: dispatch types + constants]
        PR2[PR-2: persist + budget + permissions]
        PR3[PR-3: tool-executor + partition + thin orchestrator]
    end

    subgraph infra [Infrastructure]
        PR5[PR-5: ipc/ type split]
        PR6[PR-6: db/migrations/ SQL files]
    end

    subgraph ui [UI Consolidation]
        PR8[PR-8: token-usage/ shared components]
    end

    PR1 --> PR2 --> PR3
    PR4
    PR5
    PR6
    PR7
    PR8
```

### 8.1 Tabel PR ringkas

| PR   | Status | Subject                                   | Files utama                      | Effort | Risk    | Depends |
| ---- | ------ | ----------------------------------------- | -------------------------------- | ------ | ------- | ------- |
| PR-1 | ✅     | Extract tool-dispatch types & constants   | `tool-dispatch*.ts`              | 1–2h   | Low     | —       |
| PR-2 | ✅     | Extract persist, budget, permissions      | `tool-dispatch-*.ts`             | 4–5h   | Low–Med | PR-1    |
| PR-3 | ✅     | Extract tool-executor & thin orchestrator | `tool-executor.ts`               | 1–2d   | High    | PR-2    |
| PR-4 | ✅     | Split MCPToolsSettings                    | `settings/mcp/`                  | 2–3h   | Low     | —       |
| PR-5 | ✅     | Split ipc.d.ts per domain                 | `packages/shared/src/types/ipc/` | 3–4h   | Med     | —       |
| PR-6 | ✅     | Extract db migrations to SQL files        | `src/main/db/`                   | 4–6h   | Med     | —       |
| PR-7 | 🔲     | Split WorkspaceChangesPane                | `shell/changes/`                 | 2–3h   | Low     | —       |
| PR-8 | 🔲     | Token usage shared components             | `settings/token-usage/`          | 4–5h   | Low     | —       |

**Parallelizable:** PR-4, PR-5, PR-6, PR-7 bisa jalan paralel dengan PR-1.
**Serial wajib:** PR-1 → PR-2 → PR-3.

---

## 9. Commit Message Templates (per PR)

### PR-1

```
refactor: extract tool-dispatch types and constants

Moves shared types, limits, and tool name sets out of tool-dispatch.ts
without changing runtime behavior. Prepares for executor extraction.
```

### PR-3

```
refactor: extract single-tool executor from tool-dispatch

Splits the 900-line executeSingle closure into tool-executor.ts and
reduces dispatchToolCalls to a thin orchestration layer. No policy or
quota changes.
```

### PR-4

```
refactor: split MCP settings into feature folder components

Extracts ServerCard, McpServerModal, LogsDrawer, and log helpers from
MCPToolsSettings.tsx following the chat feature module pattern.
```

### PR-6

```
refactor: move sqlite migrations into dedicated sql files

Extracts inline migration SQL from db.ts into db/migrations/sql/ for
easier review. Does not alter migration content or execution order.
```

---

## 10. Risiko & Mitigasi

| Risiko                                    | Dampak                              | Mitigasi                                                        |
| ----------------------------------------- | ----------------------------------- | --------------------------------------------------------------- |
| Regresi tool execution setelah PR-3       | Agent tidak jalan / tool skip salah | Wajib `agent-tool-hygiene.test.ts`; manual test 5 skenario      |
| Import path break setelah split IPC types | Typecheck gagal di preload/renderer | Satu PR, `typecheck` full, jangan rename public API             |
| Migrasi DB rusak setelah PR-6             | User DB corrupt                     | Jangan edit SQL existing; test fresh install + upgrade path     |
| Merge conflict di file besar              | Delay feature work                  | Mulai PR-1/PR-4 segera sebelum feature baru menyentuh file sama |
| Over-splitting                            | Terlalu banyak file kecil           | Target 150–400L per modul, bukan <50L                           |

---

## 11. Definisi Selesai (Definition of Done)

Sebuah file dianggap **selesai direfactor** jika:

- [ ] Tidak ada file baru > 500 baris kecuali ada justifikasi di PR description
- [ ] Orchestrator entry file ≤ 200 baris
- [ ] `bun run typecheck` pass
- [ ] `bun run test` pass (termasuk domain test terkait)
- [ ] Tidak ada perubahan behavior yang disengaja tanpa test baru
- [ ] Import path mengikuti konvensi project (`relative` di main, `@renderer/` di renderer)
- [ ] Dokumentasi JSDoc untuk modul krusial yang baru diekstrak

---

## 12. Langkah Berikutnya

1. Review plan ini dengan tim — konfirmasi prioritas PR-3 vs PR-4 first.
2. Buat branch `refactor/tool-dispatch-extract` untuk PR-1.
3. Update `ISSUES.md` (local) dengan task breakdown per PR jika diperlukan.
4. Setelah PR-3 selesai, re-run audit `wc -l` dan update section 3 dokumen ini.

---

## Appendix A — Perintah Audit Ulang

```bash
# Re-run setelah refactor
find src packages -type f \( -name "*.ts" -o -name "*.tsx" \) \
  ! -path "*/node_modules/*" -exec wc -l {} + | sort -rn | head -25

# Cek ukuran fungsi di tool-dispatch (setelah PR-3)
awk '/^(export )?(async )?function / {if(name) print lines, name; name=$0; lines=0; next} {lines++} END {if(name) print lines, name}' \
  src/main/agent/execution/tool-dispatch.ts
```

## Appendix B — File yang Tidak Perlu Direfactor

| File                                         | Alasan                       |
| -------------------------------------------- | ---------------------------- |
| `src/main/ipc.ts`                            | Sudah 76L — pattern ideal    |
| `src/main/providers/agentrouter-sanitize.ts` | Sudah terpisah dari provider |
| `src/main/agent/governor/*.ts`               | Sudah modular                |
| `src/renderer/src/components/chat/*`         | Sudah feature folder         |

---

_Dokumen ini dibuat otomatis dari audit codebase pada 15 Juli 2026 oleh
composer-2.5. Revisi berikutnya harus memperbarui section 3 (daftar file) dan
section 8 (PR status) setelah setiap PR merge._
