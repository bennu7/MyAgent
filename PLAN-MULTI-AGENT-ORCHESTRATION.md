# Plan: Multi-Agent Orchestration for MyAgent

> Status: **Phase 0 & Phase 1A-1B COMPLETED. Phase 2 PENDING.**
> Konteks: Diskusi dari analisa session `2a719e21` — turn 1m05s disebabkan 230K token context, bukan tool call overhead.

---

## Problem Statement

MyAgent saat ini adalah **flat single-agent**: satu model handle semua dari planning sampai eksekusi. Konsekuensinya:

- Semua history, 13+ tool definitions, dan raw tool results dikumpulkan dalam satu context thread
- Saat task kompleks (buat 6 file + test + patch), input token bisa capai **230K+** → inference lambat
- Model mahal (Sonnet, GPT-4o) dipakai untuk task trivial seperti `createFile` atau `terminal_exec`
- Tidak ada isolasi context antar subtask

---

## Prior Art dari Provider Besar

| Provider / Framework | Pattern                       | Catatan                                                                                                                     |
| -------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **Anthropic**        | Orchestrator-Subagent         | [Building Effective Agents](https://www.anthropic.com/research/building-effective-agents) — Opus/Sonnet plan, Haiku execute |
| **OpenAI**           | Agents SDK + Triage Agent     | GPT-4o-mini untuk task sederhana, GPT-4o untuk reasoning                                                                    |
| **Google**           | Agent-to-Agent (A2A) Protocol | Open standard lintas provider/framework                                                                                     |
| **LangGraph**        | StateGraph + node per agent   | Masing-masing node punya model & tools sendiri                                                                              |
| **CrewAI**           | Crew → Agent → Task hierarchy | Cap concurrent tasks 5-8, setiap agent punya role                                                                           |
| **AutoGen**          | ConversableAgent + GroupChat  | Agent bisa saling bernegosiasi                                                                                              |

Semua konvergen ke prinsip yang sama: **orchestrator besar + executor kecil**.

---

## Arsitektur yang Diusulkan untuk MyAgent

### 2-Tier Flat (Recommended — feasible tanpa rewrite besar)

```
User Prompt
    │
    ▼
┌─────────────────────────────────────────────┐
│  Tier 1: Planner Agent                      │
│  Model: dipilih user (Sonnet, GPT-4o, dll.) │
│  Tugas:                                     │
│   - Classify task complexity                │
│   - Decompose → subtask list                │
│   - Delegate ke Worker                      │
│   - Collect results → synthesize answer     │
└─────────────┬───────────────────────────────┘
              │  subtask + tools subset
    ┌─────────┼──────────────┐
    ▼         ▼              ▼
┌────────┐ ┌────────┐ ┌──────────┐
│ File   │ │Terminal│ │Reasoning │
│ Worker │ │ Worker │ │  Worker  │
│(kecil) │ │(kecil) │ │ (besar)  │
└────────┘ └────────┘ └──────────┘
```

### Worker Agent Types

| Worker               | Tools yang diizinkan                                                                                                                     | Model ideal                      | Kapan dipakai                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------- |
| **File Worker**      | `readFile`, `createFile`, `editFile`, `patchFile`, `listFiles`, `grepFile`, `getFileOutline`, `getProjectTree`, `moveFile`, `deleteFile` | Haiku, GPT-4o-mini, Gemini Flash | Buat/edit file, eksplorasi struktur           |
| **Terminal Worker**  | `terminal_exec`, `terminal_list_sessions`, git tools                                                                                     | Haiku, GPT-4o-mini               | Run commands, tests, installs                 |
| **Reasoning Worker** | Semua tools                                                                                                                              | Model sama dengan Planner        | Debug kompleks, architecture review, refactor |

---

## Keuntungan

- **Context terisolasi**: Worker hanya tahu subtask-nya, bukan full history → context per worker <20K token
- **Cost turun drastis**: ~80% tool calls bisa ke model murah (Haiku ~$0.25/MTok vs Sonnet $3/MTok)
- **Paralel subtasks**: 2-3 File Worker bisa jalan bersamaan untuk task independen
- **Response lebih cepat**: Model kecil + context kecil = latency jauh lebih rendah

---

## Trade-off & Risiko

| Risiko                                                              | Mitigasi                                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Orchestrator perlu prompt engineering kuat untuk task decomposition | Iterasi bertahap, mulai dari simple routing dulu                              |
| Error propagation kompleks (worker fail → orchestrator recovery)    | Worker selalu return structured result `{success, result, error}`             |
| Latency overhead orchestration (+1-2 LLM calls untuk planning)      | Hanya aktif untuk task yang terklasifikasi `complex`; simple task tetap flat  |
| Debugging lintas agent lebih sulit                                  | Extend `tool_calls` DB table dengan `agent_tier` dan `parent_conversation_id` |

---

## Implementasi Bertahap

### Phase 0 — Simple Task Routing (No subagent, quick win)

Tidak spawn subagent terpisah. Hanya: **classify prompt → pilih model otomatis**.

```ts
// Extend classifyTaskIntent di search-read-quota.ts
// tambah model recommendation per task type
const MODEL_BY_TASK: Record<TaskType, 'fast' | 'standard' | 'powerful'> = {
  simple_question: 'fast',
  targeted_edit: 'fast', // ← buat file, edit file → Haiku/Flash
  debugging: 'standard',
  codebase_analysis: 'standard',
  large_refactor: 'powerful',
  explicit_audit: 'powerful'
}
```

- `fast` → model kecil yang dikonfigurasi di agent settings
- `standard` → model default user
- `powerful` → model terkuat yang tersedia

**Effort**: kecil — perubahan di `agent-runtime.ts` dan UI agent settings.

---

### Phase 1 — Worker Context Isolation

Spawn child execution context (bukan model terpisah, tapi context terisolasi):

```ts
interface WorkerContext {
  task: string // subtask description
  tools: string[] // tool whitelist untuk worker ini
  model: string // model yang dipakai
  parentMessageId: string
  maxSteps: number // lebih kecil dari orchestrator
}
```

Worker tidak punya akses ke full conversation history — hanya menerima task description + relevant file context.

**Changes needed:**

- `agent-runtime.ts` — `executeWorker(ctx: WorkerContext)` method
- `agent-executor-context.ts` — tambah `tier: 'orchestrator' | 'worker'` dan `parentMessageId`
- `tool-categories.ts` — tambah `toolWhitelist` per worker type
- DB `tool_calls` — tambah kolom `agent_tier`

---

### Phase 2 — Full Orchestrator-Worker Pipeline

Orchestrator emit structured plan:

```json
{
  "subtasks": [
    {
      "id": "1",
      "type": "file",
      "task": "buat auth-types.ts dengan interface User dan Session",
      "dependencies": []
    },
    {
      "id": "2",
      "type": "file",
      "task": "buat auth-store.ts yang baca users.json",
      "dependencies": ["1"]
    },
    { "id": "3", "type": "terminal", "task": "run bun test --run", "dependencies": ["1", "2"] }
  ]
}
```

Worker subtask 1 dan 2 bisa paralel (no dependency), subtask 3 tunggu keduanya selesai.

**Changes needed:**

- Orchestrator system prompt khusus untuk emit JSON plan
- Dependency resolver di `agent-runtime.ts`
- Worker result collector + synthesizer prompt

---

## Schema DB Changes (Phase 1+)

```sql
-- Tambah kolom ke tool_calls
ALTER TABLE tool_calls ADD COLUMN agent_tier TEXT DEFAULT 'flat';
ALTER TABLE tool_calls ADD COLUMN parent_conversation_id TEXT;

-- Tambah kolom ke conversations
ALTER TABLE conversations ADD COLUMN agent_tier TEXT DEFAULT 'flat';
ALTER TABLE conversations ADD COLUMN parent_conversation_id TEXT;
```

---

## File yang Perlu Diubah

| File                                         | Perubahan                                         |
| -------------------------------------------- | ------------------------------------------------- |
| `src/main/agent/agent-runtime.ts`            | Tambah `executeWorker()`, routing logic           |
| `src/main/agent/search-read-quota.ts`        | Tambah model recommendation per task type         |
| `src/main/agent/agent-executor-context.ts`   | Tambah `tier`, `parentMessageId`, `toolWhitelist` |
| `src/main/services/system-prompt-service.ts` | Varian prompt untuk orchestrator vs worker        |
| `src/main/db.ts`                             | Migration untuk kolom baru                        |
| `packages/shared/src/types/ipc.d.ts`         | Tambah `workerModel` ke agent config              |
| UI agent settings                            | Pilih `workerModel` (fast model) per agent        |

---

## Rekomendasi Start

**Mulai dari Phase 0** — paling low-risk, hasil terasa langsung (task "buat file" dapat model lebih cepat), tidak ada breaking change ke arsitektur existing. Setelah itu evaluasi apakah Phase 1 perlu.

---

_Last updated: 2026-06-13_
