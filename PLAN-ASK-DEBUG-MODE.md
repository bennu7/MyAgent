# Response By Gemini-3.5-flash

# Debug Mode & Ask Mode — Research Notes & Feature Reference

> Catatan riset komprehensif sebagai referensi untuk implementasi fitur **Debug Mode** dan **Ask Mode** di MyAgent, terinspirasi dari Cursor IDE.

---

## 1. Overview: Cursor's Mode System

Cursor IDE menggunakan **mode system** sebagai cara untuk membatasi dan mengkonfigurasi perilaku AI berdasarkan jenis task. Setiap mode memiliki:

- **Tool access** yang berbeda (mana yang boleh dan tidak boleh)
- **System prompt** yang berbeda (behavior/personality constraints)
- **Autonomy level** yang berbeda (seberapa mandiri AI bertindak)

### Daftar Mode di Cursor

| #   | Mode       | Peran              | Kapan Digunakan                            |
| --- | ---------- | ------------------ | ------------------------------------------ |
| 1   | **Agent**  | The Builder        | Fitur baru, refactor, multi-file changes   |
| 2   | **Ask**    | The Thinker        | Q&A, eksplorasi, planning tanpa edit       |
| 3   | **Debug**  | The Troubleshooter | Bug hunting dengan pendekatan forensik     |
| 4   | **Plan**   | The Architect      | Arsitektur & strategi sebelum implementasi |
| 5   | **Manual** | The Editor         | Editing presisi, user-controlled           |
| 6   | **Custom** | User-defined       | Persona/behavior kustom                    |

### Mode Switching di Cursor

- **Dropdown menu** di chat/composer input area
- **Keyboard shortcut `Ctrl + .`** — membuka mode switching menu
- **`Shift + Tab`** — toggle antar mode

> **Sumber:** [cursor.com/docs](https://docs.cursor.com), [cursor.com/changelog](https://cursor.com/changelog), fastshortcuts.com, onehorizon.ai

---

## 2. Ask Mode — Detail Lengkap

### 2.1 Apa Itu Ask Mode?

**Ask Mode** adalah mode **read-only, conversational** yang dirancang untuk eksplorasi, Q&A, dan planning **tanpa mengubah codebase secara otomatis**. Ini berfungsi seperti **senior advisor/reviewer** yang memberikan informasi dan saran, tapi TIDAK mengedit file.

### 2.2 Capabilities Matrix

| Capability                       | Status |
| -------------------------------- | ------ |
| Read/browse files                | ✅     |
| Codebase semantic search         | ✅     |
| Answer questions                 | ✅     |
| Explain code                     | ✅     |
| Generate code snippets (di chat) | ✅     |
| Debug logic (analisis)           | ✅     |
| Plan architecture                | ✅     |
| Web search (@web)                | ✅     |
| **Edit/modify files**            | ❌     |
| **Create new files**             | ❌     |
| **Execute terminal commands**    | ❌     |
| **Auto-apply suggestions**       | ❌     |
| **MCP tools**                    | ❌     |

### 2.3 Tool Access

```
✅ ENABLED:    read_file, list_dir, codebase_search, grep_search, file_search, @web
❌ DISABLED:   edit_file, delete_file, run_terminal_command, MCP tools
```

### 2.4 Use Cases

1. **Code Understanding** — "Bagaimana middleware authentication ini bekerja?"
2. **Debugging & Diagnosis** — "Kenapa state ini tidak update?" (analisis sebelum fix)
3. **Architecture Planning** — "Haruskah pakai Repository pattern atau Service layer?"
4. **Learning & Exploration** — Memahami codebase atau library yang belum familiar
5. **Pre-implementation Planning** — Mapping solusi sebelum commit ke implementasi
6. **Code Review** — Mendapat "second opinion" tanpa modifikasi
7. **Cautious Environments** — Codebase besar/kritis yang perlu review setiap perubahan

### 2.5 UI/UX Details

- Diakses dari **mode dropdown** di chat panel
- Response berupa **chat conversational** — TIDAK ada "Apply" button atau diff view
- Mendukung **@-mentions**: `@file`, `@codebase`, `@Docs`, `@Symbols`, `@web`
- Token cost **lebih rendah** karena interaksi lebih sederhana

### 2.6 Community Best Practice: "Plan then Build"

```
Ask Mode (explore & plan) → Agent Mode (execute)
```

Banyak power user merekomendasikan:

1. Gunakan **Ask Mode** dulu untuk generate technical plan
2. Copy/summarize plan ke **Agent Mode** untuk eksekusi aktual
3. Gunakan model **lebih pintar** (Opus) untuk Ask, dan model **lebih cepat** (Sonnet) untuk Agent

> **Sumber:** [cursor.com](https://cursor.com), [medium.com](https://medium.com), [codecademy.com](https://codecademy.com), [learn-cursor.com](https://learn-cursor.com), [reddit.com/r/cursor](https://reddit.com), [altexsoft.com](https://altexsoft.com), [eastondev.com](https://eastondev.com)

---

## 3. Debug Mode — Detail Lengkap

### 3.1 Apa Itu Debug Mode?

Debug Mode adalah fitur **AI-driven agentic debugging** yang diperkenalkan di **Cursor 2.2** (Desember 2025). Berbeda dari debugger tradisional yang mengandalkan breakpoints, Debug Mode menggunakan pendekatan **hypothesis-driven** — lebih seperti investigasi forensik daripada code generation.

> [!IMPORTANT]
> **Design Principle:** Debug Mode menerapkan debugging disiplin dengan membutuhkan **evidence dan proof** sebelum meng-apply fix, bukan menebak-nebak solusi.

David Gomes (co-founder Cursor) mendeskripsikan ini sebagai **"Instrumentation Mode"** — bukan debugger tradisional.

### 3.2 The "Hypothesize-Instrument-Observe" Loop

```mermaid
flowchart TD
    A["🐛 User describes bug"] --> B["🧠 Agent generates hypotheses"]
    B --> C["📝 Agent auto-injects logging"]
    C --> D["👤 User reproduces bug manually"]
    D --> E["📊 Agent analyzes runtime logs"]
    E --> F{Root cause found?}
    F -->|No| G["🔄 Refine hypotheses + more logs"]
    G --> C
    F -->|Yes| H["🔧 Agent proposes targeted fix"]
    H --> I["👤 User verifies fix"]
    I --> J{Bug fixed?}
    J -->|Yes| K["✅ User clicks 'Mark Fixed'"]
    K --> L["🧹 Agent auto-removes all instrumentation"]
    J -->|No| G
```

### 3.3 Detailed Workflow Steps

#### Step 1: Hypothesis Generation

- User mendeskripsikan bug
- Agent menganalisis codebase dan generate **multiple hypotheses** tentang root cause
- Agent **TIDAK langsung** suggest fix

#### Step 2: Automated Instrumentation

- Untuk menguji hipotesis, agent **otomatis inject logging statements** ke code
- Log melacak: variables, execution paths, timing, function arguments

#### Step 3: Log Ingestion (2 Mekanisme)

**a) HTTP Server (Primary):**

```
- Cursor spin up temporary local HTTP server (127.0.0.1:7242)
- Instrumented code includes fetch() calls → NDJSON format
- Agent reads logs real-time
```

**b) File-based Logging (Fallback):**

```
- fs.appendFileSync ke designated debug log file
- Digunakan saat HTTP logging tidak cocok
```

#### Step 4: Manual Reproduction

- User diminta **manual reproduce bug** di aplikasi
- Saat user trigger bug, agent "listen in" pada runtime logs

#### Step 5: Evidence-Based Analysis

- Agent review captured runtime data untuk validate/reject hipotesis
- Jika data kurang, refine hipotesis → tambah targeted logging → minta reproduction lagi

#### Step 6: Targeted Fix

- Setelah root cause ditemukan, agent propose **precise code fix**
- Fix berbasis evidence, bukan spekulatif

#### Step 7: Verification & Cleanup

- User diminta reproduce bug lagi dengan fix applied
- Jika fix berhasil, user klik **"Mark Fixed"** button
- Agent **otomatis remove SEMUA instrumentation** (logging, debug regions, temp files)

### 3.4 Capabilities Matrix

| Capability                   | Status                     |
| ---------------------------- | -------------------------- |
| Read/browse files            | ✅                         |
| Codebase semantic search     | ✅                         |
| Edit files (inject logging)  | ✅                         |
| Delete files                 | ✅                         |
| Execute terminal commands    | ✅                         |
| Auto-inject instrumentation  | ✅ (unique)                |
| Auto-cleanup instrumentation | ✅ (unique)                |
| Web search                   | ✅                         |
| MCP tools                    | ✅                         |
| **Build new features**       | ❌ (not designed for this) |

### 3.5 Tool Access

```
✅ ENABLED:    read_file, list_dir, codebase_search, grep_search, file_search,
               edit_file, delete_file, run_terminal_command, MCP tools,
               instrumentation tools (unique to Debug)
❌ NOT DESIGNED: New feature creation, large refactors
```

### 3.6 Key UI Elements

- **Mode dropdown** — pilih "Debug" dari dropdown
- **CLI command** — `/debug` (added April 2026)
- **"Mark Fixed" button** — muncul di UI untuk konfirmasi bug resolved
- **Chat-based conversation** — agent menjelaskan hipotesis dan minta reproduction
- Menampilkan **file changes** (instrumentation injection) seperti agent mode biasa

### 3.7 Debug vs Agent — Perbandingan

| Aspek                | Agent Mode                      | Debug Mode                          |
| -------------------- | ------------------------------- | ----------------------------------- |
| **Primary Goal**     | Building & Refactoring          | Finding & Fixing Bugs               |
| **Strategy**         | Multi-file autonomous execution | Hypothesis → Instrument → Observe   |
| **User Role**        | Sets goals, reviews changes     | Manually reproduces bugs            |
| **Workflow**         | Constructive/Generative         | Forensic/Investigative              |
| **Autonomy**         | High                            | Lower (requires human reproduction) |
| **Token Efficiency** | Higher consumption              | More efficient (systematic)         |
| **Fix Approach**     | Direct code generation          | Evidence-based                      |
| **Cleanup**          | N/A                             | Auto-removes instrumentation        |

### 3.8 Language-Agnostic Design

> [!TIP]
> Debug Mode **language-agnostic** karena menggunakan standard log statements (HTTP requests atau file writes), bukan language-specific debugger protocols (LSP). Ini bekerja di virtually any language.

### 3.9 Community Feedback

**Positif:**

- "Game changer" untuk hard-to-find runtime bugs
- Lebih token-efficient dari blind Agent mode untuk debugging
- Structured hypothesis approach melatih disiplin debugging

**Kritik:**

- Kadang salah syntax logging untuk framework/language tertentu
- Bisa default ke trial-and-error saat gagal
- Kehilangan "big picture" context di codebase besar

**Best practices:**

- Set language-specific standards di rules file
- Minta overview planned changes sebelum fix
- Commit code sebelum debug session untuk easy rollback

> **Sumber:** [davidgomes.com](https://davidgomes.com) (Cursor co-founder blog), [docs.cursor.com](https://docs.cursor.com), [cursor.com/changelog](https://cursor.com/changelog), [syn-cause.com](https://syn-cause.com), [stackademic.com](https://stackademic.com), [builder.io](https://builder.io), Reddit r/cursor

---

## 4. Perbandingan Tool Access Antar Mode

| Tool                   | Agent | Ask | Plan | Debug |    Manual    |
| ---------------------- | :---: | :-: | :--: | :---: | :----------: |
| `read_file`            |  ✅   | ✅  |  ✅  |  ✅   |      ✅      |
| `edit_file`            |  ✅   | ❌  |  ❌  |  ✅   | ✅ (limited) |
| `delete_file`          |  ✅   | ❌  |  ❌  |  ✅   |      ❌      |
| `run_terminal_command` |  ✅   | ❌  |  ❌  |  ✅   |      ❌      |
| `codebase_search`      |  ✅   | ✅  |  ✅  |  ✅   |      ❌      |
| `grep_search`          |  ✅   | ✅  |  ✅  |  ✅   |      ❌      |
| `file_search`          |  ✅   | ✅  |  ✅  |  ✅   |      ❌      |
| `list_dir`             |  ✅   | ✅  |  ✅  |  ✅   |      ❌      |
| `@web` search          |  ✅   | ✅  |  ✅  |  ✅   |      ❌      |
| MCP tools              |  ✅   | ❌  |  ❌  |  ✅   |      ❌      |
| Instrumentation        |  ❌   | ❌  |  ❌  |  ✅   |      ❌      |

---

## 5. Mapping ke Arsitektur MyAgent

### 5.1 Ask Mode — Mapping ke MyAgent

#### Apa yang Perlu Dibangun

```
┌──────────────────────────────────────────────────────┐
│ ASK MODE — "Read-Only Advisor"                       │
├──────────────────────────────────────────────────────┤
│                                                      │
│  System Prompt:                                      │
│  - Role: "Senior technical advisor"                  │
│  - Constraint: "NEVER edit files or run commands"    │
│  - Behavior: "Explain, analyze, suggest, plan"       │
│                                                      │
│  Allowed Tools:                                      │
│  ✅ readFile, listFiles, searchCode                  │
│  ✅ gitStatus, gitLog, gitDiff, gitBranch, gitRemote │
│  ✅ readMemory (future)                              │
│  ❌ writeFile, editFile, createPatch                 │
│  ❌ terminal_exec, terminal_send_input               │
│  ❌ writeMemory (debatable)                          │
│                                                      │
│  UI Changes:                                         │
│  - Mode dropdown di ChatInputBar                     │
│  - Tidak ada "Apply" / diff view di response         │
│  - Response murni chat conversational                │
│  - Badge visual "Ask Mode" di topbar                 │
│                                                      │
│  Architecture:                                       │
│  - Mode disimpan di Zustand store (chat-store)       │
│  - Mode dikirim ke agent:execute via IPC             │
│  - Main process filter tool berdasarkan mode         │
│  - System prompt di-inject berdasarkan mode          │
│                                                      │
└──────────────────────────────────────────────────────┘
```

#### Perubahan yang Diperlukan

| Layer     | File                                 | Perubahan                                    |
| --------- | ------------------------------------ | -------------------------------------------- |
| **Types** | `packages/shared/src/types/ipc.d.ts` | Tambah `mode` field di `AgentExecutePayload` |
| **Store** | `src/renderer/src/stores/`           | Tambah `chatMode` state                      |
| **UI**    | `ChatInputBar.tsx`                   | Tambah mode dropdown                         |
| **UI**    | `ChatTopBar.tsx`                     | Tambah mode badge/indicator                  |
| **UI**    | `MessageItem.tsx`                    | Sembunyikan Apply/diff UI di Ask mode        |
| **Main**  | `src/main/ipc.ts`                    | Filter tools berdasarkan mode                |
| **Main**  | System prompt builder                | Inject mode-specific system prompt           |

---

### 5.2 Debug Mode — Mapping ke MyAgent

> [!WARNING]
> Debug Mode **jauh lebih kompleks** dari Ask Mode. Memerlukan infrastruktur baru untuk instrumentation, log ingestion, dan hypothesis-driven workflow.

#### Apa yang Perlu Dibangun

```
┌──────────────────────────────────────────────────────┐
│ DEBUG MODE — "Hypothesis-Driven Troubleshooter"      │
├──────────────────────────────────────────────────────┤
│                                                      │
│  System Prompt:                                      │
│  - Role: "Senior debugging specialist"               │
│  - Constraint: "NEVER guess. Always hypothesize,     │
│    instrument, observe, then fix."                   │
│  - Behavior: "Inject logging → ask user to reproduce │
│    → analyze logs → propose evidence-based fix"      │
│                                                      │
│  Allowed Tools (semua + tambahan):                   │
│  ✅ readFile, listFiles, searchCode                  │
│  ✅ gitStatus, gitLog, gitDiff, gitBranch, gitRemote │
│  ✅ writeFile, editFile (untuk inject logging)       │
│  ✅ terminal_exec, terminal_read_output              │
│  ✅ NEW: instrument_code (inject logging)            │
│  ✅ NEW: read_debug_logs (baca log ingestion)        │
│  ✅ NEW: cleanup_instrumentation (hapus semua log)   │
│                                                      │
│  New Infrastructure:                                 │
│  - Debug log ingest server (HTTP localhost:7242)     │
│  - File-based log fallback                           │
│  - "Mark Fixed" UI button                            │
│  - Instrumentation tracking (file → injected lines)  │
│  - Auto-cleanup system                               │
│                                                      │
│  UI Changes:                                         │
│  - Mode dropdown di ChatInputBar                     │
│  - "Mark Fixed" button di chat panel                 │
│  - Debug session indicator/badge                     │
│  - Instrumentation file change display               │
│  - Hypothesis display in chat                        │
│                                                      │
└──────────────────────────────────────────────────────┘
```

#### New Components Required

| Component                   | Purpose                                                         | Complexity |
| --------------------------- | --------------------------------------------------------------- | ---------- |
| **Debug Log Ingest Server** | HTTP server (localhost) untuk receive runtime logs              | Medium     |
| **Instrumentation Engine**  | Auto-inject logging statements ke code                          | High       |
| **Log Parser**              | Parse NDJSON logs dari ingest server                            | Low        |
| **Cleanup Engine**          | Track dan remove semua injected instrumentation                 | Medium     |
| **Debug Session Manager**   | Manage debug session lifecycle                                  | Medium     |
| **"Mark Fixed" UI**         | Button + confirmation dialog                                    | Low        |
| **Hypothesis Display**      | Show agent's hypotheses in chat                                 | Low        |
| **Debug-specific tools**    | `instrument_code`, `read_debug_logs`, `cleanup_instrumentation` | Medium     |

---

## 6. Recommended Implementation Strategy

### Phase A: Ask Mode (LOW COMPLEXITY — ⚡ Quick Win)

> [!TIP]
> Ask Mode bisa di-implement dalam **1-2 sprint** karena hanya butuh tool filtering dan system prompt changes. Tidak ada infrastruktur baru.

```
1. Tambah mode type dan store state
2. Tambah mode dropdown UI di ChatInputBar
3. Filter tools di main process berdasarkan mode
4. Inject mode-specific system prompt
5. Sembunyikan Apply/diff UI di Ask mode
6. Test dan polish
```

### Phase B: Debug Mode (HIGH COMPLEXITY — 🔧 Significant Engineering)

> [!CAUTION]
> Debug Mode butuh **3-5 sprint** karena memerlukan infrastruktur baru (ingest server, instrumentation engine, cleanup system). Recommend implement setelah Artifact System selesai.

```
1. Tambah debug-specific tools (instrument, read_logs, cleanup)
2. Implement debug log ingest server (HTTP localhost)
3. Implement file-based log fallback
4. Build instrumentation tracking system
5. Implement auto-cleanup engine
6. Build "Mark Fixed" UI flow
7. Write debug-specific system prompt
8. Implement debug session lifecycle management
9. Test dengan real debugging scenarios
10. Polish UX dan edge cases
```

---

## 7. Simplified Ask Mode (MVP Approach)

Untuk implementasi pertama yang cepat, Ask Mode bisa disederhanakan:

```typescript
// Mode type
type ChatMode = 'agent' | 'ask' | 'debug'

// Tool filtering di main process
function getToolsForMode(mode: ChatMode, allTools: ToolDefinition[]): ToolDefinition[] {
  const readOnlyTools = [
    'readFile',
    'listFiles',
    'searchCode',
    'gitStatus',
    'gitLog',
    'gitDiff',
    'gitBranch',
    'gitRemote'
  ]

  switch (mode) {
    case 'ask':
      return allTools.filter((t) => readOnlyTools.includes(t.name))
    case 'debug':
      return [...allTools, ...debugSpecificTools]
    case 'agent':
    default:
      return allTools
  }
}

// System prompt injection
function getModeSystemPrompt(mode: ChatMode): string {
  switch (mode) {
    case 'ask':
      return `You are in ASK MODE. You are a senior technical advisor.
RULES:
- NEVER modify files or execute commands
- ONLY read, analyze, explain, and suggest
- Provide code snippets in chat for the user to manually apply
- Focus on understanding, planning, and architecture discussions`

    case 'debug':
      return `You are in DEBUG MODE. You are a systematic debugging specialist.
RULES:
- ALWAYS form hypotheses before attempting fixes
- Inject logging/instrumentation to test hypotheses
- Ask the user to reproduce the bug after instrumentation
- Analyze runtime logs before proposing fixes
- Provide evidence-based fixes, never speculative ones
- Clean up all instrumentation after fix is verified`

    default:
      return '' // Agent mode uses default system prompt
  }
}
```

---

## 8. Custom Modes (Future Extensibility)

Cursor juga mendukung **Custom Modes** — user-defined modes dengan:

- Custom system instruction/prompt
- Model selection per mode
- Tool permission toggles
- Keybinding assignment

Ini bisa menjadi **Phase C** di MyAgent:

```typescript
interface CustomMode {
  id: string
  name: string
  icon: string
  systemPrompt: string
  allowedTools: string[] // whitelist
  disabledTools: string[] // blacklist
  defaultModel?: string
  keybinding?: string
}
```

---

## 9. Source References — Validated

| #   | Source                                               | Type            | Relevance                       |
| --- | ---------------------------------------------------- | --------------- | ------------------------------- |
| 1   | [docs.cursor.com](https://docs.cursor.com)           | Official docs   | Mode documentation, tool list   |
| 2   | [cursor.com/changelog](https://cursor.com/changelog) | Changelog       | Feature release history         |
| 3   | [davidgomes.com](https://davidgomes.com)             | Co-founder blog | Debug Mode technical details    |
| 4   | [stackademic.com](https://stackademic.com)           | Blog            | Mode comparisons                |
| 5   | [reddit.com/r/cursor](https://reddit.com/r/cursor)   | Community       | Best practices, feedback        |
| 6   | [eastondev.com](https://eastondev.com)               | Blog            | Ask vs Agent comparison         |
| 7   | [syn-cause.com](https://syn-cause.com)               | Blog            | Debug Mode UX walkthrough       |
| 8   | [builder.io](https://builder.io)                     | Blog            | YOLO mode, terminal integration |
| 9   | [learn-cursor.com](https://learn-cursor.com)         | Tutorial        | Mode usage guides               |
| 10  | [medium.com](https://medium.com)                     | Blog            | Various mode explainers         |
| 11  | [altexsoft.com](https://altexsoft.com)               | Blog            | Feature analysis                |
| 12  | [codecademy.com](https://codecademy.com)             | Tutorial        | Cursor fundamentals             |
| 13  | [gitconnected.com](https://gitconnected.com)         | Blog            | Custom modes                    |
| 14  | [egghead.io](https://egghead.io)                     | Tutorial        | Custom modes config             |

---

## Open Questions

> [!IMPORTANT]
> Pertanyaan yang perlu dijawab sebelum implementasi:

1. **Ask Mode scope:** Apakah Ask Mode di MyAgent juga bisa **write memory** (`writeMemory` tool)? Cursor tidak punya memory system, tapi MyAgent punya. Menulis memory bisa berguna untuk menyimpan catatan dari sesi Ask.

2. **Debug Mode priority:** Apakah Debug Mode akan di-implement sebelum atau sesudah **Artifact System** (ISSUE-020) dan **MCP Plugin** (Phase 5)? Recommend setelah Artifact karena Debug butuh infrastruktur lebih besar.

3. **Mode persistence:** Apakah mode selection di-persist per conversation atau per session? Cursor meng-persist per chat session.

4. **Custom Modes:** Apakah MyAgent akan mendukung custom modes di masa depan? Jika ya, arsitektur mode system harus extensible dari awal.

5. **Debug Mode MVP:** Apakah Debug Mode MVP bisa dimulai **tanpa** HTTP ingest server, hanya dengan file-based logging + terminal output parsing? Ini mengurangi kompleksitas Phase B secara signifikan.

6. **Safety integration:** Bagaimana mode berinteraksi dengan safety system yang sudah ada (3-tier: safe/approval/autonomous)? Ask Mode secara natural sudah "safe mode". Debug Mode mungkin perlu "approval" mode karena inject logging ke code.

---

# Response by GPT-5.5

# Ask Mode MVP untuk MyAgent

## Summary

Implementasi pertama sebaiknya fokus ke `Ask Mode` saja: mode read-only untuk eksplorasi, penjelasan, review, dan planning tanpa file edit atau terminal execution. Debug Mode ditunda karena butuh instrumentation/log ingestion yang jauh lebih besar.

Keputusan yang dikunci:

- Scope: `Ask Mode MVP`.
- Persistence: mode disimpan per `chat_session`.
- Ask Mode: read-only total, termasuk tidak boleh write memory.

## Key Changes

- Tambah type `ChatMode = 'agent' | 'ask'`.
- Tambah kolom `mode TEXT DEFAULT 'agent'` di `chat_sessions`, agar tiap session punya mode sendiri.
- Tambah API IPC `chatSession:updateMode(sessionId, mode)` dan expose lewat preload/shared types.
- Tambah state/action di `chat-session-store` untuk update mode aktif.
- Tambah mode selector di `ChatInputBar` atau area composer:
  - `Agent`: mode normal, tools seperti sekarang.
  - `Ask`: read-only advisor.
- Tambah badge mode di `ChatTopBar`, misalnya `Ask` / `Agent`.

## Main Process Behavior

- Ubah `agent:execute` agar menerima `mode`.
- Jika renderer tidak mengirim mode, main process fallback ke mode dari `chat_sessions.mode`.
- Buat helper `getToolsForMode(mode, allTools)`:
  - `agent`: semua tools.
  - `ask`: hanya `readFile`, `listFiles`, `searchCode`, `gitStatus`, `gitLog`, `gitDiff`, `gitBranch`, `gitRemote`.
- Pakai filtered tools untuk:
  - payload model provider.
  - token estimate di `token:get-session-base-size`.
  - runtime execution guard: jika model tetap memanggil tool di luar whitelist, return error dan jangan execute.
- Tambah mode-specific prompt:
  - Ask harus menjelaskan, menganalisis, memberi saran, dan boleh memberi snippet di chat.
  - Ask dilarang mengubah file, menjalankan terminal command, atau menyimpan memory.
- Jangan hanya mengandalkan prompt; enforcement wajib di main process.

## Renderer Behavior

- Mode selector membaca `activeSession.mode`.
- Saat mode berubah:
  - update store optimistically.
  - persist ke `chatSession:updateMode`.
  - refresh token base karena tool list berubah.
- `useAgentExecution` mengirim `mode` ke `window.api.agent.execute`.
- `useSessionTokens` mengirim `mode` atau main process mengambil mode dari `sessionId`.
- UI copy:
  - `Agent`: “Build, edit, run tools”
  - `Ask`: “Read-only analysis”
- Tidak perlu ubah semua message rendering. Untuk MVP, cukup pastikan Ask Mode tidak menampilkan affordance yang menyiratkan auto-apply jika fitur itu muncul nanti.

## Deferred Debug Mode

- Jangan implement Debug Mode di tahap ini.
- Siapkan arsitektur supaya bisa ditambah nanti lewat `ChatMode`, prompt registry, dan tool whitelist.
- Debug Mode future perlu plan terpisah untuk:
  - debug session lifecycle.
  - instrumentation tracking.
  - log ingestion server atau file fallback.
  - `Mark Fixed` flow.
  - cleanup instrumentation.

## Test Plan

- `bun run typecheck`
- `bun run build`
- Manual test:
  - Buat dua chat session, set satu `Agent`, satu `Ask`, restart app, pastikan mode masing-masing tetap tersimpan.
  - Di Ask Mode, minta baca/analisa file: tool read/search boleh jalan.
  - Di Ask Mode, minta edit file atau run terminal: model tidak menerima terminal/write tools dan main process tetap menolak jika ada tool call terlarang.
  - Pindah ke Agent Mode, terminal tools tetap mengikuti safety approval seperti sekarang.
  - Token indicator berubah saat mode berubah karena daftar tools berbeda.

## References

- Cursor Modes docs: [cursor.com/docs](https://cursor.com/docs)
- Cursor Debug Mode blog: [Introducing Debug Mode](https://cursor.com/blog/debug-mode)
