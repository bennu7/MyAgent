# MyAgent — Product Requirements Document (Unified PRD)

**Version:** 2.5.0  
**Status:** Active single source of truth  
**Current Stage:** Phase 1 Complete + Phase 2 Complete (Gemini-first AI Runtime) + Phase 3A Partial (Rich Renderer) + Phase 3B Complete (Terminal MVP) + Phase 3C Complete (Tool Expansion & Safety Approval) + Phase 4 Partial (Provider Gateway & Multi-provider) + Phase 5 Partial (UI Polish)  
**Next Stage:** Terminal Moat — Session Binding UX, Log Persistence, Interactive Playbooks  
**Last Updated:** 2026-07-16  
**Source:** Unified from `PRD.md`, `PRD-v2.md`, current implementation status, and architecture review recommendations

---

## 1. Executive Summary

**MyAgent** adalah aplikasi desktop berbasis Electron untuk menjadi **persistent AI engineering workspace**: satu tempat bagi developer untuk menjalankan AI agent di atas **terminal interaktif yang sudah mereka siapkan** — bukan menggantikan terminal dengan shell sekali pakai.

**Tagline internal:** _Login once. Agent stays in your shell._

Arah produk bukan sekadar `chat -> response`, tetapi:

- **Terminal-attached first (core moat)**: agent menempel ke sesi PTY yang sama dengan user; login manual sekali, context interaktif (`mysql>`, `psql`, SSH, REPL) tetap hidup tanpa credential masuk ke model.
- **Workspace-first**: setiap project punya context, memory, conversation, artifacts, dan terminal state.
- **Artifact-first**: output penting disimpan sebagai file, diagram, plan, patch, atau review result.
- **Provider-flexible**: multi-provider dan custom provider adalah enabler, bukan diferensiator utama.
- **Multi-agent ready**: Planner, Executor, Reviewer/Monitor bekerja dengan role, tool, model, dan permission berbeda.
- **Plugin-ready**: MCP menjadi jalur utama untuk memperluas tool ecosystem.

> Lihat **[§1.1 Product Positioning](#11-product-positioning--terminal-attached-ai)** untuk perbandingan kompetitif dan roadmap moat terminal.

### Current Product Reality

Saat ini implementasi sudah kuat untuk foundation, Gemini-first runtime, rich preview renderer, terminal MVP, safety approval gate, dan multi-provider gateway:

- Electron + React + TypeScript app sudah berjalan.
- SQLite schema sudah tersedia untuk projects, agents, conversations, tool calls, artifacts, plugins, workspace memory, dan terminal_sessions; namun fitur artifact dan plugin masih belum fully implemented. Fitur Terminal dan Keamanan sudah terimplementasi secara penuh.
- Gemini API integration sudah berjalan dengan model selection dan function calling.
- **OpenRouter integration** sudah berjalan dengan 357+ models dari berbagai provider (Google, Anthropic, OpenAI, Meta, Mistral, NVIDIA, dll).
- **ProviderGateway** sudah implement dengan support untuk Gemini, OpenAI, OpenRouter.
- **Custom models** support dengan provider routing.
- **Model context window metadata** tersedia dan ditampilkan di UI.
- **Cancel button** untuk stop agent execution immediately.
- Agentic loop ReAct-style sudah tersedia untuk filesystem/git tools.
- Workspace project persistence dan chat history persistence sudah tersedia.
- UI chat, Markdown rendering, syntax highlighting, tool calls accordion, project creation, model dropdown, agent dropdown, dan clear history sudah tersedia.
- **Rich Preview Renderer**: Chat renderer sudah mendukung Mermaid fenced blocks dan structured chart fenced blocks (`chart` / `chartjs`) dengan validasi `ChartSpecV1`, lazy loading, dynamic theme sync, warning/error shell, fullscreen inspection, dan export PNG/CSV sesuai jenis visual.
- **Terminal MVP & Integration**: Sesi terminal interaktif berbasis PTY (`node-pty`) terintegrasi langsung di tab utama dan panel samping kanan obrolan chat. Mendukung penggantian nama terminal via double-click / double-tap dan hover pencil icon, auto-spawn sesi baru jika kosong, dan pemilihan sesi dinamis jika aktif lebih dari satu.
- **Agent Terminal Tools & Safety Approval**: Agent dibekali dengan terminal tools (`terminal_exec`, `terminal_list_sessions`, `terminal_read_output`, `terminal_send_input`). Eksekusi command shell interaktif diawasi oleh sistem persetujuan keamanan 3-tingkat (safety approval modal) yang mencegah eksekusi sepihak untuk perintah berisiko tinggi.
- **Vision Fallback Chain**: Rantai fallback berurutan otomatis (hingga 3 model vision pilihan pengguna) untuk melayani pembacaan input gambar jika model utama yang dipilih bertipe _text-only_. Dilengkapi dengan timeout adaptif (default 30 detik), _isolated abort signal per-attempt_, penyederhanaan prompt deskripsi visual, dan penyaringan (_stripping_) Base64 lampiran visual dari history runtime.

Fitur yang belum selesai dan menjadi prioritas berikutnya:

- Artifact persistence service, IPC CRUD, dan filesystem storage flow.
- Artifact detection/extraction dan artifact CRUD UI.
- Artifact Library full-page dan right workspace panel side-by-side.
- Save as Artifact flow yang memanfaatkan rich preview renderer yang sudah ada.
- Event bus untuk agent-to-agent communication.
- MCP plugin registry.
- RLM/refinement loop dan cost tracking.
- Terminal session log persistence to file/DB (restorasi histori terminal setelah restart aplikasi).

---

## 1.1 Product Positioning — Terminal-Attached AI

### One-liner

**MyAgent = AI yang bekerja di terminal yang sudah kamu login — bukan AI yang spawn shell baru tiap perintah.**

### Masalah yang kita solve (dan kebanyakan agent tidak)

| Skenario                                       | Coding agent umum (OpenCode, Cursor Agent, dll.)                        | MyAgent                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Sudah login ke MySQL / PostgreSQL / SSH        | Agent butuh credential di prompt, atau login ulang via one-shot command | Agent kirim SQL/command ke **prompt aktif** di sesi yang sama            |
| Password / 2FA                                 | Sering masuk history chat atau tool args                                | **User ketik manual**; agent hanya detect `waitingForManualInput`        |
| Context interaktif (`mysql>`, `=>`, `sqlite>`) | Hilang setelah command selesai                                          | **Tetap stay** di REPL/CLI yang sama                                     |
| Analisa filesystem                             | Sering lewat `bash`/`find` (terikat state shell)                        | `readFile` / `listFiles` / `searchCode` **terpisah** dari state terminal |

### Mental model

```mermaid
flowchart LR
    U[User] -->|login manual sekali| T[PTY Terminal Session]
    T -->|tetap hidup| C[mysql / psql / ssh / shell]
    A[AI Agent] -->|terminal_exec / terminal_send_input| T
    A -->|readFile / git / rankFilesBySize| F[Filesystem — independent]
```

Agent **nempel** ke terminal user. Filesystem tools **tidak** bergantung pada prompt terminal — sehingga agent bisa audit codebase sambil terminal sedang di dalam database CLI.

### Apa yang sudah ada (foundation moat)

| Capability                             | Status     | Implementasi                                               |
| -------------------------------------- | ---------- | ---------------------------------------------------------- |
| PTY persisten per project              | ✅         | `terminal-manager.ts`, right-dock Terminal tab             |
| Agent attach ke sesi aktif             | ✅         | `terminal_exec`, `terminal_send_input`                     |
| Deteksi prompt interaktif DB/REPL      | ✅         | `terminal-output-parser.ts`                                |
| Manual input / password firewall       | ✅ Partial | `waitingForManualInput`; credential tidak dikirim ke model |
| Safety approval untuk command berisiko | ✅         | 3-tier approval modal                                      |
| System prompt: filesystem ≠ terminal   | ✅         | `system-prompt-service.ts`                                 |

### Bukan diferensiator (table stakes)

Fitur berikut **berguna** tetapi **bukan alasan** memilih MyAgent vs tool lain:

- Multi-provider / custom provider
- Tool governor & budget optimization
- `rankFilesBySize` / Codebase Health panel
- Rich preview (Mermaid, chart)

Fitur di atas mendukung kualitas agent, tetapi kompetitor mature sudah punya setara. **Moat utama tetap terminal-attached workflow.**

### Perbandingan singkat

|                                 | OpenCode                           | MyAgent                                                                |
| ------------------------------- | ---------------------------------- | ---------------------------------------------------------------------- |
| **Fokus utama**                 | AI developer dengan akses project  | Workspace di mana AI ngobrol dengan terminal yang sudah disiapkan user |
| **Shell model**                 | `bash` tool — command execution    | PTY session persisten — interactive attach                             |
| **Login sekali, pakai berkali** | Bukan core narrative               | **Core value proposition**                                             |
| **Kematangan produk**           | Tinggi (community, LSP, subagents) | Sedang (infra kuat, polish UX masih berjalan)                          |

**Kesimpulan positioning:** Jangan compete head-to-head dengan OpenCode di "berapa banyak model". Compete di **"agent yang menghormati sesi terminal interaktif kamu"**.

### Roadmap moat — 3 fitur berikutnya (prioritas)

#### M1. Terminal Session Binding UX

**Masalah:** Agent bisa pakai terminal tools, tapi user belum selalu tahu **sesi mana** yang dipakai agent.

**Target:**

- UI eksplisit: "Agent menggunakan **Terminal #2** (`mysql>` prod_db)"
- Pilih/bind sesi default per chat session
- Indikator visual saat agent menulis ke PTY vs filesystem tools
- Mencegah agent salah sesi saat multi-tab terminal aktif

**Files:** `TerminalPane.tsx`, `ChatPanel` / agent context, `terminal-ipc.ts`, settings per project.

**Success:** User selalu tahu agent bekerja di terminal yang sama yang mereka lihat.

---

#### M2. Terminal Log Persistence & Session Restore

**Masalah:** Setelah restart app, sesi PTY hilang — user harus login ulang ke DB/SSH.

**Target:**

- Persist scrollback / command log ke SQLite atau file per `terminal_session`
- Restore metadata sesi (nama, cwd, last prompt state) setelah restart
- Optional: reattach ke sesi yang sama jika proses masih hidup (platform-dependent)

**Files:** `terminal-manager.ts`, `db` migrations, `terminal-ipc.ts`.

**Success:** Riwayat terminal survive restart; onboarding ulang ke DB/SSH minimal.

---

#### M3. Interactive Session Playbooks

**Masalah:** User tahu mau pakai workflow "sudah SSH ke staging, tolong audit log" tapi harus menjelaskan panjang ke agent.

**Target:**

- Template playbook per project: `mysql-local`, `psql-staging`, `ssh-deploy`, dll.
- Playbook = "asumsi prompt sudah di X; agent tidak boleh exit kecuali diminta"
- Shortcut di chat: pilih playbook → agent inherit terminal binding + system hint
- Credential **tidak pernah** masuk playbook — hanya state prompt yang diharapkan

**Files:** `.workspace/playbooks/`, playbook picker UI, `preparer.ts` / system prompt injection.

**Success:** User login manual → pilih playbook → agent langsung produktif tanpa improvisasi `find | wc` atau login ulang.

---

### Anti-goals (untuk fokus)

- ❌ Menjadi "OpenCode dengan Electron"
- ❌ Feature race multi-provider / jumlah model
- ❌ Memaksa agent tahu username/password database
- ❌ Spawn shell baru untuk tiap tool call saat sesi interaktif sudah ada

### Kapan MyAgent adalah pilihan tepat

1. Kamu sering kerja di **database CLI, SSH, atau REPL** yang sudah login.
2. Kamu tidak mau **credential** masuk ke chat history atau tool args.
3. Kamu mau **satu workspace** (chat + terminal + git changes + audit) untuk satu project.
4. Kamu OK memilih model **tier powerful** untuk task kompleks — infra governor membantu, tapi model lemah tetap noisy.

---

## 2. Product Vision

MyAgent bertujuan menjadi **AI engineering orchestrator** yang membantu developer mengerjakan project coding dengan context yang persisten, tool yang aman, dan agent yang bisa dispesialisasi berdasarkan jenis task.

Visi jangka panjang:

> User memberi goal engineering, MyAgent memahami workspace, memilih agent/model/tool yang sesuai, menghasilkan plan, menjalankan aksi aman, menyimpan artifact, dan mempertahankan context lintas sesi.

### Core Use Cases

1. **Code Understanding** — AI membaca codebase, menjelaskan arsitektur, dan menemukan lokasi logic penting.
2. **Architecture Planning** — Planner agent membuat plan, design doc, diagram Mermaid, dan task breakdown.
3. **Code Execution** — Executor agent menulis/mengubah code, menjalankan command, dan membaca output terminal.
4. **Code Review** — Reviewer agent mengaudit diff, menemukan bug, dan memberi rekomendasi terstruktur.
5. **Project Memory** — MyAgent mengingat convention, decision, active task, dan conversation history per project.
6. **Artifact Workspace** — Markdown, Mermaid, plan, patch, dan review result tersimpan sebagai artifact.
7. **Plugin-powered Research** — MCP tools seperti Context7, Exa, GitHub, Notion, dan custom tools bisa dipakai agent.

---

## 3. Problems & Pain Points

### 3.1 Non-persistent Terminal (Core Problem — Primary Moat)

AI coding tools sering memakai shell baru sehingga state hilang:

- CLI login perlu diulang.
- Environment variable tidak konsisten.
- Docker/service context hilang.
- Interactive process sulit dilanjutkan.
- Credential database/SSH sering diminta ulang ke model atau dimasukkan ke prompt.

MyAgent menyelesaikan ini dengan **terminal-attached AI**: sesi PTY persisten yang dibuka user, login manual sekali, lalu agent menempel ke prompt aktif (`terminal_exec` / `terminal_send_input`) dengan approval gate untuk command berisiko. Ini adalah **alasan utama** produk ini ada — lihat [§1.1](#11-product-positioning--terminal-attached-ai).

### 3.2 Disposable AI Context

AI tools sering lupa:

- Architecture decision sebelumnya.
- Coding convention project.
- Progress task.
- Hasil percakapan lama.
- Tool result penting.

MyAgent menyelesaikan ini lewat SQLite conversation history, workspace memory file, artifact storage, dan future semantic memory.

### 3.3 Text-only Workflow

Engineering workflow membutuhkan lebih dari chat:

- Markdown docs.
- Mermaid diagrams.
- Diff/review result.
- Terminal output.
- Logs.
- Generated files.
- Task plans.

Karena itu MyAgent memposisikan artifact sebagai output utama, bukan hanya chat response.

### 3.4 Provider Lock-in

Provider AI berubah cepat. Developer perlu fleksibilitas memilih model terbaik untuk task tertentu:

- Model reasoning mahal untuk planning dan review.
- Model cepat/murah untuk execution dan summarization.
- Local model untuk privacy/offline tasks.

MyAgent harus punya ProviderGateway agar fitur agent tidak terkunci pada satu SDK/provider.

---

## 4. Target Users

### 4.1 Fullstack Engineers

Needs:

- AI coding assistance yang memahami project.
- Persistent terminal dan workspace memory.
- Review diff, test output, dan docs generation.
- Tool execution yang aman.

### 4.2 AI-assisted Developers

Needs:

- Multiple specialized agents.
- Cheap fast model untuk task ringan.
- Premium reasoning model untuk planning/review.
- Conversation history yang tidak hilang.

### 4.3 Technical Architects

Needs:

- Architecture planning.
- Diagram generation.
- Markdown artifact.
- System decision tracking.

### 4.4 Power Users / Automation Builders

Needs:

- MCP/custom tools.
- Provider flexibility.
- Workflow templates.
- Cost and execution observability.

---

## 5. Product Philosophy

### 5.1 Artifact First

Output utama MyAgent bukan hanya chat, tetapi artifact yang dapat disimpan, dibuka ulang, dan dipakai dalam workflow engineering.

Artifact utama:

- Markdown docs.
- Mermaid diagrams.
- Task plans.
- Patch/diff notes.
- Review reports.
- Architecture decisions.
- Terminal execution reports.

### 5.2 Persistent Context

Workspace harus ingat:

- Conversation history.
- Workspace memory.
- Architecture notes.
- Active tasks.
- Tool calls.
- Project metadata.
- Future terminal state.

### 5.3 Agent Specialization

Tidak semua task perlu model mahal.

| Task                        | Recommended Agent   | Model Type        |
| --------------------------- | ------------------- | ----------------- |
| Architecture planning       | Planner             | Premium reasoning |
| Code review                 | Reviewer            | Premium/balanced  |
| CRUD/simple code generation | Executor            | Cheap fast        |
| Search/docs lookup          | Research/tool agent | Cheap fast or MCP |
| Markdown cleanup            | Writer/Executor     | Cheap fast        |

### 5.4 Safety Before Autonomy

Agent boleh powerful, tetapi user tetap memegang kontrol untuk aksi berisiko:

- File write.
- Delete operation.
- Terminal command destructive.
- Network/plugin access.
- Credential access.
- Git commit/push.

### 5.5 Progressive Complexity

User baru harus bisa langsung pakai mode sederhana. Fitur advanced seperti multi-agent orchestration, MCP, RLM, dan credential injection harus optional dan bertahap.

---

## 6. MVP Scope & Non-goals

### 6.1 MVP Final Scope

MVP final MyAgent mencakup:

1. Gemini-first AI runtime.
2. Project management dan persistence.
3. Conversation persistence dan context memory.
4. Built-in agents: Planner, Executor, Reviewer.
5. Filesystem read/list/search tools.
6. Git status/log/diff/branch/remote tools.
7. Workspace memory via `.workspace/memory.md` dan `.workspace/architecture.md`.
8. Markdown rendering dan code block UX.
9. Artifact detection/extraction.
10. Mermaid diagram preview.
11. Terminal MVP dengan PTY dan xterm.js.
12. Safety approval untuk terminal/write/destructive tools.
13. ProviderGateway untuk multi-provider tahap awal.
14. Plugin-ready architecture via MCP bridge.

Catatan scope:

- Item 1-12 adalah prioritas MVP dekat sebelum app terasa lengkap untuk single-user engineering workflow.
- Item 13-14 adalah scope transisi menuju post-MVP/v1.5 agar fondasi multi-provider dan plugin tidak perlu dirombak ulang.

### 6.2 Non-goals for MVP

Tidak termasuk MVP awal:

- Full autonomous deployment.
- Browser automation.
- Voice assistant.
- Cloud distributed agents.
- Team collaboration realtime.
- Marketplace publik.
- Mobile app.
- Fully autonomous self-healing agent tanpa approval.
- RLM default untuk semua task.

---

## 7. Current Implementation Status

### 7.1 Phase 1 — Foundation: Complete

Implemented:

- Electron + electron-vite setup.
- React + TypeScript renderer.
- Tailwind CSS dark theme.
- Native modules setup: `better-sqlite3`, `node-pty` dependency.
- SQLite database with WAL mode and migrations.
- IPC bridge with preload script and context isolation.
- API key management via safeStorage.
- Zustand stores for project/agent/settings state.

### 7.2 Phase 2 — Gemini-first AI Runtime: Complete

Implemented:

- Gemini API integration using `@google/genai`.
- Curated model listing.
- Dynamic model selection.
- Function calling support.
- ReAct-style multi-step tool loop.
- Max tool execution step guard.
- Filesystem tools: `readFile`, `listFiles`, `searchCode`.
- Git tools: `gitStatus`, `gitLog`, `gitDiff`, `gitBranch`, `gitRemote`.
- System prompt builder with workspace memory and architecture file.
- Conversation history loading with max 20 messages.
- Tool call streaming events.
- Tool call persistence.
- **Agent execution cancellation** with cancel button.

### 7.3 Phase 4 — Provider Gateway & Multi-provider: Partial Complete

Implemented:

- **ProviderGateway abstraction** with ModelProvider interface.
- **Gemini provider** with model listing and generation.
- **OpenAI provider** with model listing and generation.
- **OpenRouter provider** with 357+ models from multiple providers.
- **Custom models** support with provider routing.
- **Model context window metadata** (tokens, pricing) from OpenRouter API.
- **Provider filtering** - only show models from providers with active API keys.
- **Dynamic model grouping** by provider name in UI.
- **Context window display** in model dropdown (e.g., "1000K").

Not yet implemented:

- Anthropic provider.
- Ollama/local provider.
- Provider settings UI for API key management.
- Default model per agent role.
- Cost tracking dashboard.
- Provider-specific safety rules.

Implemented:

- Main layout shell.
- Sidebar with project list and create project modal.
- Chat panel with streaming response.
- Markdown rendering.
- Syntax highlighting.
- Copy code button with feedback.
- Tool calls accordion.
- Agent dropdown.
- Model dropdown.
- Clear history button.
- Keyboard zoom shortcut improvements.

### 7.5 Phase 5 — UI Polish: Partial Complete

Implemented:

- Main layout shell.
- Sidebar with project list and create project modal.
- Chat panel with streaming response.
- Markdown rendering.
- Syntax highlighting.
- Copy code button with feedback.
- Tool calls accordion.
- Agent dropdown.
- Model dropdown with context window info.
- Clear history button.
- Keyboard zoom shortcut improvements.
- **Cancel button** for stopping agent execution.
- **Provider filtering** - only show models from active providers.
- **Dynamic provider labels** in model dropdown.
- **Modular chat renderer** with `components/chat`, `hooks/chat`, and shared renderer types in `types/chat.ts`.

### 7.6 Not Yet Implemented / Partial

Not yet implemented:

- Artifact save/list/get/delete IPC and UI.
- Artifact detection from AI response.
- Mermaid rendering component.
- Terminal PTY manager.
- xterm.js UI.
- Terminal session persistence/resume.
- Agent terminal execution tool.
- Approval modal/safety gate.
- ProviderGateway abstraction.
- OpenAI/Anthropic/Ollama integration.
- MCP client integration.
- Plugin manifest and plugin UI.
- Agent Registry CRUD.
- Event bus and AgentMessage persistence.
- Hierarchical Planner -> Executor -> Reviewer orchestration.
- RLM engine.
- Cost tracking.

---

## 8. Architecture Overview

### 8.1 High-level Architecture

```txt
Electron Desktop App
        |
        v
+-------------------------------+
| Renderer Process (React)      |
| - UI components               |
| - Zustand stores              |
| - Markdown/Mermaid renderer   |
| - xterm.js terminal UI        |
| - Artifact views              |
+---------------+---------------+
                |
                | IPC Bridge (preload)
                v
+-------------------------------+
| Main Process                  |
| - IPC handlers                |
| - AgentRuntime                |
| - ProviderGateway             |
| - ToolRegistry                |
| - TerminalManager             |
| - EventBus                    |
| - MCP PluginBridge            |
| - Permission/Safety layer     |
| - SQLite services             |
+---------------+---------------+
                |
                v
+-------------------------------+
| Local Resources               |
| - SQLite database             |
| - .workspace files            |
| - OS keychain/safeStorage     |
| - PTY shell processes         |
| - MCP server subprocesses     |
+-------------------------------+
```

### 8.2 Process Separation

| Component       | Process              | Reason                                     |
| --------------- | -------------------- | ------------------------------------------ |
| React UI        | Renderer             | DOM rendering and interactivity            |
| Zustand state   | Renderer             | Local UI state                             |
| SQLite          | Main                 | Native module and trusted storage          |
| AI runtime      | Main                 | API key isolation and tool control         |
| ProviderGateway | Main                 | Provider credentials stay outside renderer |
| Tool execution  | Main                 | Permission and path safety                 |
| PTY terminal    | Main / future daemon | Shell execution and streaming              |
| MCP client      | Main                 | Plugin lifecycle and credentials           |

### 8.3 Recommended Module Split

`ipc.ts` should stay thin. As features grow, move logic into service modules:

```txt
src/main/
├── ipc.ts                      # registers IPC routes only
├── services/
│   ├── project-service.ts
│   ├── conversation-service.ts
│   ├── artifact-service.ts
│   ├── agent-service.ts
│   ├── provider-service.ts
│   ├── terminal-service.ts
│   ├── credential-service.ts
│   └── cost-service.ts
├── agents/
│   ├── agent-runtime.ts
│   ├── agent-registry.ts
│   ├── event-bus.ts
│   └── rlm-engine.ts
├── providers/
│   ├── provider-gateway.ts
│   ├── google-provider.ts
│   ├── openai-provider.ts
│   ├── anthropic-provider.ts
│   └── ollama-provider.ts
├── tools/
│   ├── tool-registry.ts
│   ├── filesystem-tools.ts
│   ├── git-tools.ts
│   ├── memory-tools.ts
│   ├── terminal-tools.ts
│   └── mcp-tools.ts
└── security/
    ├── permission-engine.ts
    ├── safety-classifier.ts
    └── path-safety.ts
```

This split reduces risk when adding terminal, provider, MCP, and multi-agent features.

### 8.4 Renderer Module Split

The React renderer should keep feature UI, feature hooks, stores, and shared renderer-only types separated. Chat is the current reference pattern:

```txt
src/renderer/src/
├── components/
│   ├── chat/
│   │   ├── ChatPanel.tsx
│   │   ├── ChatTopBar.tsx
│   │   ├── ChatInputBar.tsx
│   │   ├── ChatMessageList.tsx
│   │   ├── MessageItem.tsx
│   │   └── TokenUsageIndicator.tsx
│   ├── dropdowns/
│   ├── MarkdownResponse.tsx
│   └── ToolCallsAccordion.tsx
├── hooks/
│   ├── chat/
│   │   ├── useAgentExecution.ts
│   │   ├── useChatToolCalls.ts
│   │   └── useSessionTokens.ts
│   ├── useChatHistory.ts
│   └── useStores.ts
├── stores/
└── types/
    └── chat.ts
```

Renderer type ownership rules:

- Use `src/renderer/src/types/` for renderer-only domain types shared by components and hooks.
- Use `packages/shared/src/types/` only for cross-process contracts such as preload and IPC APIs.
- Keep feature hooks under `hooks/<feature>/` when they coordinate IPC listeners, streaming state, or derived UI state.
- Keep top-level `components/` for reusable UI and feature folders such as `components/chat/` for composed screens.

---

## 9. Technology Stack

### 9.1 Current Stack

| Layer                  | Technology                        | Status                              |
| ---------------------- | --------------------------------- | ----------------------------------- |
| Desktop                | Electron                          | Implemented                         |
| Bundler                | electron-vite / Vite              | Implemented                         |
| UI                     | React + TypeScript                | Implemented                         |
| Styling                | Tailwind CSS                      | Implemented                         |
| State                  | Zustand                           | Implemented                         |
| Database               | SQLite + better-sqlite3           | Implemented                         |
| AI Provider            | Google Gemini via `@google/genai` | Implemented                         |
| Markdown               | react-markdown                    | Implemented                         |
| Syntax highlighting    | highlight.js / rehype-highlight   | Implemented                         |
| Terminal native module | node-pty                          | Dependency present, feature pending |

### 9.2 Planned Stack

| Layer                | Technology                        | Purpose                          |
| -------------------- | --------------------------------- | -------------------------------- |
| Provider abstraction | Vercel AI SDK or custom gateway   | Multi-provider runtime           |
| Providers            | Google, OpenAI, Anthropic, Ollama | Model flexibility                |
| Terminal UI          | xterm.js + fit/serialize addons   | Terminal rendering and state     |
| Diagrams             | Mermaid                           | Diagram preview                  |
| Charts               | Chart.js + react-chartjs-2        | Structured data visualization    |
| Plugin layer         | MCP SDK                           | External tool registry           |
| Credentials          | keytar + safeStorage              | OS keychain credential isolation |
| Validation           | zod                               | Tool input schema validation     |

### 9.3 Provider SDK Direction

Short-term: keep Gemini working through `@google/genai` while extracting a provider interface.  
Mid-term: evaluate Vercel AI SDK for provider-agnostic generate/stream/tool calling.  
Long-term: ProviderGateway hides SDK differences from AgentRuntime.

---

## 10. Provider & Model Gateway

### 10.1 Goal

MyAgent must support multiple AI providers without rewriting agent runtime, tool system, UI, or persistence.

Supported provider roadmap:

1. Google Gemini — ✅ implemented.
2. OpenAI — ✅ implemented (basic).
3. OpenRouter — ✅ implemented (357+ models).
4. Anthropic Claude — planned.
5. Ollama/local LLM — planned.
6. Custom OpenAI-compatible endpoint — future.

### 10.2 ProviderGateway Interface

```typescript
interface ModelProvider {
  id: 'google' | 'openai' | 'anthropic' | 'ollama' | 'openrouter' | 'custom'
  name: string
  displayName: string
  isConfigured(): boolean
  listModels(): Promise<ModelInfo[]>
  generate(request: GenerateRequest): Promise<GenerateResult>
}

interface ModelInfo {
  id: string
  name: string
  displayName: string
  description: string
  supportedMethods: string[]
  type: 'text' | 'vision' | 'unknown'
  contextWindow?: number // tokens
  inputPrice?: number // per 1M tokens
  outputPrice?: number // per 1M tokens
}

interface GenerateRequest {
  model: string
  system?: string
  messages: ModelMessage[]
  tools?: ToolDefinition[]
  maxSteps?: number
  temperature?: number
  metadata?: {
    projectId?: string
    agentId?: string
    taskId?: string
  }
}
```

### 10.3 Model Routing Strategy

Default role-to-model routing:

| Agent           | Default Model Type              | Reason                                              |
| --------------- | ------------------------------- | --------------------------------------------------- |
| Planner         | Premium reasoning               | Architecture and decomposition require high quality |
| Executor        | Cheap fast                      | Execution requires many iterations and tool calls   |
| Reviewer        | Premium/balanced                | Bug detection needs stronger reasoning              |
| Research/Tool   | Cheap fast or provider-specific | Usually retrieval or summarization                  |
| Evaluator (RLM) | One tier below generator        | Reduce cost while providing critique                |

### 10.4 Provider UI Requirements

Provider settings should include:

- Provider status: connected/disconnected.
- API key setup and test connection.
- Model list refresh.
- Default model per agent role.
- Cost metadata per model if available.
- Local provider detection for Ollama.

### 10.5 Implementation Rule

Do not add OpenAI/Anthropic directly into `agent:execute`. Add ProviderGateway first, then plug providers into it.

### 10.6 Vision Fallback Chain for Text-Only Models

Ketika model utama yang dipilih oleh pengguna adalah model _text-only_ (tidak mendukung input gambar, seperti DeepSeek-R1 atau Llama-3-70B), namun pengguna melampirkan gambar pada percakapan:

1. **Sequential Fallback Pipeline**:
   - Sistem akan memotong (intercept) jalannya request sebelum dikirim ke model utama.
   - Gambar akan dikirimkan secara berurutan (_sequential_) ke model vision fallback yang dikonfigurasi (maksimal 3 model, misal: Model 1 -> Model 2 -> Model 3).
   - Prompt khusus dikirim ke model vision fallback untuk mendeskripsikan gambar secara padat dan langsung: `"Describe the key visible elements, text, code, or structure in the image(s) concisely. Keep the description direct and brief so a text-only AI model can understand it, without introductory or concluding remarks."`
2. **Timeout & Resource Isolation**:
   - Batas timeout dapat dikonfigurasi oleh user (default `30000ms` / 30 detik).
   - Setiap attempt memiliki `AbortController` terisolasi. Jika attempt melebihi batas timeout, request API di-abort secara aktif untuk mencegah resource leaks, dan sistem langsung mencoba model fallback berikutnya.
   - Pembatalan oleh pengguna pada eksekusi utama (_parent abort signal_) otomatis membatalkan seluruh rantai fallback yang sedang berjalan.
3. **Payload Sanitization**:
   - Hasil teks deskripsi gambar akan disisipkan ke bagian atas prompt utama di bawah header `[Image Analysis Context]`.
   - Data visual Base64 asli akan dibuang (_stripped_) dari payload pesan aktif dan riwayat pesan masa lalu (_message contentParts_) agar model utama _text-only_ tidak menolak request dengan error `400 Bad Request`.

---

## 11. Agent System

### 11.1 Built-in Agents

| Agent    | Role       | Purpose                                                            | Default Permissions                    |
| -------- | ---------- | ------------------------------------------------------------------ | -------------------------------------- |
| Planner  | planning   | Break down goals, write architecture docs, generate plans/diagrams | read, memory write, artifact write     |
| Executor | execution  | Modify code, call tools, run terminal commands after approval      | read, write, terminal approval         |
| Reviewer | review     | Audit code, review diff, find bugs, suggest improvements           | read, git read, no write by default    |
| Monitor  | monitoring | Future: track parallel tasks, failures, retries                    | read event bus, no destructive actions |

### 11.2 Agent Manifest

```typescript
interface AgentManifest {
  id: string
  name: string
  role: 'planner' | 'executor' | 'reviewer' | 'monitor' | 'tool'
  model: {
    provider: 'google' | 'openai' | 'anthropic' | 'ollama' | 'custom'
    modelId: string
    apiKeyRef?: string
  }
  tools: string[]
  permissions: AgentPermissions
  safetyMode: 'safe' | 'approval' | 'autonomous'
  rlm?: RlmConfig
}
```

### 11.3 Agentic Loop

Each agent follows a ReAct-style loop:

```txt
1. Receive user goal + project context + agent config.
2. Build system prompt from role, workspace memory, architecture, and recent history.
3. Send messages to selected provider/model with allowed tools.
4. If model requests tool call, evaluate permission.
5. Execute allowed tool or request approval.
6. Feed tool result back to model.
7. Repeat until final answer or max step limit.
8. Persist response, tool calls, cost, and artifacts.
```

### 11.4 Hierarchical Multi-agent System

Future orchestration:

```txt
User Goal
   |
   v
Planner Agent
   | creates subtasks
   +--> Executor A
   +--> Executor B
   +--> Research Agent
   |
   v
Reviewer / Monitor
   | validates result
   v
Final Answer + Artifacts
```

### 11.5 AgentMessage Protocol

```typescript
interface AgentMessage {
  id: string
  from: string
  to: string | 'broadcast'
  type:
    | 'task_assign'
    | 'task_result'
    | 'task_failed'
    | 'status_update'
    | 'critique_request'
    | 'critique_result'
    | 'abort'
  payload: {
    taskId: string
    content: string
    context?: Record<string, unknown>
    score?: number
    critique?: string
    iteration?: number
  }
  timestamp: number
  priority: 'high' | 'normal' | 'low'
}
```

### 11.6 Parallel Execution Rule

Parallel executors should use `Promise.allSettled()` so one failed subtask does not cancel all work. Monitor/Reviewer handles retry or user escalation.

---

## 12. Tool System

### 12.1 Current Tools

Filesystem tools:

- `readFile` — Read file content (all file types)
- `listFiles` — List directory contents
- `searchCode` — Search pattern in all files (all file types supported, no filter)

Git tools:

- `gitStatus` — Show git status
- `gitLog` — Show commit history
- `gitDiff` — Show uncommitted changes
- `gitBranch` — List branches
- `gitRemote` — Show remote configuration

### 12.2 Planned Tools

Memory tools:

- `readMemory`
- `writeMemory`
- `appendMemory`

Artifact tools:

- `createArtifact`
- `listArtifacts`
- `readArtifact`

Write tools:

- `writeFile`
- `editFile`
- `createPatch`

Terminal tools:

- `terminal_exec`
- `terminal_read_output`
- `terminal_send_input`
- `terminal_kill`

MCP tools:

- Namespaced by plugin, e.g. `exa_search`, `context7_lookup`, `github_get_pr`.

### 12.3 Tool Definition

```typescript
interface ToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  permission: ToolPermission
  execute(args: unknown, context: ToolContext): Promise<ToolResult>
}

interface ToolPermission {
  read?: boolean
  write?: boolean
  terminal?: boolean
  network?: boolean
  credential?: boolean
  destructive?: boolean
  requiresApproval?: boolean
}
```

### 12.4 Tool Registry Rule

All tools, including MCP tools, must register through one internal ToolRegistry. AgentRuntime should not care whether a tool is local, terminal, git, memory, or MCP.

### 12.5 Path Safety

All filesystem tools must enforce project-root path constraints. Absolute paths are allowed only if they resolve inside the active project root, unless a future user-approved workspace permission expands access.

---

## 13. Workspace Memory & Persistence

### 13.1 Workspace Folder

Each project gets a `.workspace/` folder:

```txt
.workspace/
├── memory.md
├── architecture.md
├── artifacts/
├── agents.json              # future
├── terminal-state.json      # future lightweight metadata
└── decisions.md             # future architecture decisions
```

### 13.2 Workspace Memory Files

`memory.md` stores:

- Project conventions.
- Active tasks.
- Known pitfalls.
- Important decisions.
- User preferences.

`architecture.md` stores:

- System overview.
- Module boundaries.
- Data flow.
- Integration notes.
- Mermaid diagrams if useful.

### 13.3 Conversation History

Current behavior:

- Conversations are stored per project and agent.
- Latest history is loaded before model execution.
- Max 20 messages are used to avoid token overflow.

Future improvement:

- Summarize older history into memory.
- Add semantic retrieval for large projects.
- Track tool result summaries separately.

### 13.4 Context Assembly Order

System prompt builder should assemble context in this order:

1. Product/agent role instruction.
2. Project metadata.
3. Workspace memory.
4. Architecture notes.
5. Agent permissions and tool rules.
6. Recent conversation history.
7. Current user task.

---

## 14. Artifact System

### 14.1 Goal

Artifact system turns valuable AI output into reusable files and records. User should not copy-paste long AI output manually.

### 14.2 Artifact Types

| Type         | Extension     | Example                               |
| ------------ | ------------- | ------------------------------------- |
| markdown     | `.md`         | PRD, docs, changelog, onboarding      |
| mermaid      | `.mmd`        | flowchart, ERD, sequence diagram      |
| chart        | `.chart.json` | structured quantitative visualization |
| plan         | `.md`         | task breakdown, checklist             |
| patch        | `.patch`      | generated diff or suggested patch     |
| review       | `.md`         | code review report                    |
| terminal-log | `.log`        | command execution report              |

### 14.3 Detection Rules

AI response can be offered as artifact when:

- It contains Mermaid fenced block.
- It has Markdown heading and substantial length.
- It contains multiple checklist items.
- It contains patch/diff block.
- It is a structured review report.

### 14.4 Required IPC

- `artifact:save`
- `artifact:list`
- `artifact:get`
- `artifact:delete`

### 14.5 Required UI

- Save as Artifact button inside rich renderer.
- Artifact list view per project.
- Artifact detail preview.
- Delete artifact with confirmation.
- Open artifact path in file manager.

### 14.6 Rich Preview Relationship

Phase 3A sekarang dibagi menjadi dua lapisan:

1. **Rich Preview Renderer** — sudah partial implemented di chat:
   - Mermaid fenced block preview.
   - Structured chart preview dari `chart` / `chartjs`.
   - Validation, theme sync, export, dan fullscreen inspect.
2. **Artifact System** — masih next work:
   - persistence file + metadata;
   - save/list/get/delete flow;
   - Artifact Library;
   - side-by-side artifact workspace panel;
   - reuse renderer yang sama untuk preview artifact.

### 14.7 Storage Rule

Artifact content should be stored in `.workspace/artifacts/`, and metadata stored in SQLite `artifacts` table.

---

## 15. Terminal System

### 15.1 Goal

Terminal in MyAgent is a controlled execution environment that can be used by both user and agent.

### 15.2 Implementation Strategy

Build terminal in stages:

1. **Terminal MVP** — spawn, write, stream output, resize, kill.
2. **Terminal UI** — xterm.js tabs, attach/detach sessions.
3. **Agent terminal tool** — command execution through approval gate.
4. **Session metadata persistence** — save cwd, shell, status, agent_id.
5. **Best-effort resume** — attach if process still exists; otherwise show ended state and logs.
6. **Credential injection** — inject approved credentials per agent/tool.

### 15.3 Terminal Lifecycle

```txt
Create -> Active -> Detached -> Resumed or Ended -> Destroyed
```

### 15.4 Terminal Tools

```typescript
const terminalTools = [
  {
    name: 'terminal_exec',
    description: 'Execute a shell command in the agent terminal',
    parameters: {
      command: 'string',
      timeout: 'number'
    }
  },
  {
    name: 'terminal_read_output',
    description: 'Read recent output from terminal session',
    parameters: {
      lines: 'number'
    }
  },
  {
    name: 'terminal_send_input',
    description: 'Send input to interactive process',
    parameters: {
      input: 'string'
    }
  }
]
```

### 15.5 Credential Injection

Credential injection is future advanced functionality, not Terminal MVP.

Rules:

- Credentials stored in OS keychain.
- Renderer never receives raw credential values.
- Agent can request credential access only through approved tool execution.
- Credential access is logged without secret value.
- Per-agent and per-plugin scoping is required.

### 15.6 Safety Gate

Commands are classified before execution:

| Risk        | Examples                                            | Behavior                                 |
| ----------- | --------------------------------------------------- | ---------------------------------------- |
| Safe        | `pwd`, `ls`, `npm test`                             | Execute if agent has terminal permission |
| Caution     | `npm install`, `git checkout`, long-running command | Ask approval depending on project config |
| Destructive | `rm -rf`, `drop table`, `truncate`, force push      | Always require explicit approval         |

---

## 16. Plugin & MCP Registry

### 16.1 Goal

MyAgent acts as MCP Client/Host so users can add external capabilities without hardcoding every integration.

### 16.2 Built-in Plugin Candidates

| Plugin         | Transport      | Auth          | Capability              |
| -------------- | -------------- | ------------- | ----------------------- |
| Context7       | SSE/HTTP       | none          | documentation lookup    |
| Exa            | SSE/HTTP       | API key       | web/semantic search     |
| GitHub         | SSE/HTTP       | API key/OAuth | repo, issues, PR review |
| Notion         | HTTP           | OAuth         | docs read/write         |
| Filesystem MCP | stdio          | none/local    | local file tools        |
| Custom MCP     | stdio/SSE/HTTP | varies        | user-defined            |

### 16.3 Plugin Manifest

```typescript
interface McpPluginManifest {
  id: string
  name: string
  icon?: string
  transport: 'stdio' | 'sse' | 'http' | 'websocket'
  serverUrl?: string
  command?: string
  args?: string[]
  authType: 'none' | 'api_key' | 'oauth'
  apiKeyRef?: string
  capabilities: string[]
  enabledForAgents: string[]
}
```

### 16.4 MCP Tool Bridge

```txt
MCP Server -> tool list -> ToolRegistry -> AgentRuntime -> Provider tool call -> MCP execute -> Tool result -> Model
```

### 16.5 Security Requirements

- User approves plugin install.
- User sees requested capabilities.
- Plugin credentials are scoped.
- Network access is explicit.
- Tool calls are logged.
- Plugin can be disabled per project or per agent.

---

## 17. Recursive Language Model (RLM) Engine

### 17.1 Concept

RLM is an optional refinement loop:

```txt
Generate -> Evaluate -> Refine -> Repeat until threshold or max iterations
```

It should be used selectively for high-value outputs:

- Architecture plans.
- PRD/doc generation.
- Code review reports.
- Complex refactor plans.
- Security audit summaries.

### 17.2 Non-default Rule

RLM must not be enabled globally by default because it can:

- Increase cost.
- Increase latency.
- Produce repetitive loops.
- Over-optimize simple answers.

Default behavior: off. User or agent preset can enable it per task.

### 17.3 RLM Interface

```typescript
interface RlmConfig {
  enabled: boolean
  maxIterations: number
  scoreThreshold: number
  evaluatorModel?: string
  criteria?: string[]
}

interface RlmResult {
  output: string
  finalScore: number
  iterations: number
  history: Array<{
    iteration: number
    output: string
    score: number
    critique: string
  }>
}
```

### 17.4 Evaluator Strategy

Recommended default: separate evaluator using a cheaper model than generator.

Example:

- Planner generator: premium reasoning model.
- Evaluator: balanced/cheap model with strict rubric.

### 17.5 UI Requirements

When RLM is enabled, UI should show:

- Iteration number.
- Score.
- Critique summary.
- Final output.
- Cost estimate.

---

## 18. UI / UX Specification

### 18.1 UX Principles

1. **Simple by default** — User should not need to understand orchestration to start.
2. **Transparent actions** — Show tool calls, command execution, file changes, and approval requests.
3. **Artifact-centric** — Important output should be saveable and browsable.
4. **Provider clarity** — Agent/model/provider choices must be visible but not overwhelming.
5. **Trust-building** — Always explain what agent did and what changed.

### 18.2 Main Layout

Recommended layout:

```txt
+--------+----------------------+----------------------------------+
| Icon   | Sidebar Panel        | Main Area                        |
| Bar    | - Projects           | - Topbar                         |
|        | - Sessions           | - Activity Feed / Chat           |
|        | - Views              | - Artifact / Terminal / Plugins  |
|        | - MCP Plugins        | - Input Bar                      |
+--------+----------------------+----------------------------------+
```

### 18.3 Navigation Views

Primary views:

- Chat / Activity.
- Terminal.
- Artifacts.
- Files / Workspace memory.
- Plugins.
- Settings.

### 18.4 Input Bar

Input bar should include:

- Agent dropdown.
- Model dropdown.
- Provider indicator.
- Token/cost estimate.
- Attachment button.
- Auto-resize textarea.
- Send/stop button.
- Optional broadcast mode.

### 18.5 Rich Renderer

Renderer supports:

- Markdown.
- GFM tables.
- Code blocks with syntax highlighting.
- Copy button.
- Mermaid fenced code blocks.
- Structured chart fenced code blocks (`chart` / `chartjs`) with `ChartSpecV1`.
- Rich preview error and warning shell.
- Fullscreen visual inspect.
- PNG / CSV export from rich preview.
- Artifact save button.
- Tool call pills/accordion.
- Artifact reuse in future Artifact panel/library.

### 18.6 Activity Feed Item

```txt
[Avatar] AgentName   timestamp   [status]
         Message / result
         [tool: readFile] [tool: gitDiff] [artifact: plan.md]
```

Statuses:

- thinking
- running
- waiting-approval
- done
- failed
- stopped

### 18.7 Provider Settings UX

Provider setup should be one page:

- Google Gemini.
- OpenAI.
- Anthropic.
- Ollama/local.
- Custom endpoint.

Each provider shows:

- API key status.
- Test connection.
- Available models.
- Default model per agent role.
- Cost metadata if known.

---

## 19. Database Schema

### 19.1 Existing Tables

`projects`

- id
- name
- path
- created_at
- updated_at

`agents`

- id
- name
- model
- role
- system_prompt
- tools JSON
- permissions JSON
- safety_mode
- config JSON

`terminal_sessions`

- id
- project_id
- shell
- cwd
- status
- started_at
- ended_at

`artifacts`

- id
- project_id
- type
- title
- path
- created_by_agent
- created_at

`conversations`

- id
- project_id
- agent_id
- role
- content
- tool_calls JSON
- created_at

`tool_calls`

- id
- conversation_id
- project_id
- agent_id
- step
- tool_name
- tool_args JSON
- tool_result JSON
- status
- created_at

`plugins`

- id
- name
- type
- transport
- config JSON
- enabled

`workspace_memory`

- id
- project_id
- key
- value
- updated_at

### 19.2 Required Schema Additions

`agent_messages`

- id TEXT PRIMARY KEY
- from_agent_id TEXT NOT NULL
- to_agent_id TEXT
- type TEXT NOT NULL
- payload TEXT JSON
- task_id TEXT
- priority TEXT
- created_at DATETIME DEFAULT CURRENT_TIMESTAMP

`rlm_iterations`

- id TEXT PRIMARY KEY
- task_id TEXT NOT NULL
- agent_id TEXT NOT NULL
- iteration INTEGER NOT NULL
- output TEXT
- score INTEGER
- critique TEXT
- created_at DATETIME DEFAULT CURRENT_TIMESTAMP

`cost_records`

- id TEXT PRIMARY KEY
- task_id TEXT
- project_id TEXT
- agent_id TEXT
- provider TEXT
- model TEXT
- input_tokens INTEGER
- output_tokens INTEGER
- estimated_cost_usd REAL
- created_at DATETIME DEFAULT CURRENT_TIMESTAMP

`plugin_credentials`

- id TEXT PRIMARY KEY
- plugin_id TEXT NOT NULL
- keychain_ref TEXT NOT NULL
- created_at DATETIME DEFAULT CURRENT_TIMESTAMP

`agent_credentials`

- id TEXT PRIMARY KEY
- agent_id TEXT NOT NULL
- keychain_ref TEXT NOT NULL
- scope TEXT
- created_at DATETIME DEFAULT CURRENT_TIMESTAMP

### 19.3 Schema Improvement Notes

Recommended migrations:

- Add `agent_id` to `terminal_sessions` for per-agent isolation.
- Add `provider` to `agents` to support multi-provider routing.
- Add `rlm_config` to `agents` as JSON.
- Add indexes for conversations by project/agent/time.
- Add indexes for artifacts by project/type/time.
- Use transactions for project deletion and conversation clearing.

---

## 20. IPC Contract

### 20.1 Existing IPC Handlers

Settings:

- `settings:get-api-key`
- `settings:set-api-key`

Models:

- `models:list`

Agent:

- `agent:execute`
- `agent:stop`

Tool calls:

- `tool-call:save`
- `tool-call:list`

Projects:

- `project:list`
- `project:create`
- `project:delete`

Dialog:

- `dialog:open-directory`

Conversations:

- `conversation:list`
- `conversation:save`
- `conversation:clear`

Database debug:

- `db:query`

Terminal placeholder:

- `terminal:spawn`
- `terminal:list`

### 20.2 Existing Streaming Events

- `agent:stream`
- `agent:stream-end`
- `agent:tool-call`
- `agent:tool-call-complete`

### 20.3 Required Next IPC Handlers

Artifacts:

- `artifact:save`
- `artifact:list`
- `artifact:get`
- `artifact:delete`

Terminal:

- `terminal:spawn`
- `terminal:write`
- `terminal:resize`
- `terminal:kill`
- `terminal:list`
- `terminal:attach`
- `terminal:exec`

Providers:

- `provider:list`
- `provider:set-api-key`
- `provider:test`
- `provider:list-models`
- `provider:set-default-model`

Agents:

- `agent:list`
- `agent:create`
- `agent:update`
- `agent:delete`
- `agent:broadcast`
- `agent:assign-task`

Plugins:

- `plugin:list`
- `plugin:install`
- `plugin:connect`
- `plugin:disconnect`
- `plugin:enable-for-agent`

RLM:

- `rlm:configure`
- `rlm:history`

Cost:

- `cost:list`
- `cost:summary`

Credentials:

- `credential:set`
- `credential:delete`
- `credential:list-metadata`

### 20.4 Required New Events

- `terminal:data`
- `terminal:exit`
- `terminal:error`
- `approval:requested`
- `approval:resolved`
- `agent:message`
- `rlm:iteration`
- `rlm:complete`
- `cost:update`
- `plugin:status-change`

---

## 21. Security & Approval Model

### 21.1 Electron Security

Required:

- `nodeIntegration: false`.
- `contextIsolation: true`.
- Preload exposes whitelisted APIs only.
- No raw database access from renderer in production.
- Validate all IPC payloads.

### 21.2 API Key & Credential Security

Rules:

- API keys stored encrypted through OS-level secure storage.
- Renderer never receives secret values.
- Logs must never contain secrets.
- Credential metadata may be stored in SQLite, secret value stays in keychain.

### 21.3 Permission System

Permission categories:

- `read_file`
- `write_file`
- `delete_file`
- `terminal_execute`
- `network_access`
- `credential_access`
- `git_read`
- `git_write`
- `destructive_action`

### 21.4 Safety Modes

| Mode       | Behavior                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| safe       | Read-only tools only. No write/terminal/destructive actions.                                               |
| approval   | Ask user before write/terminal/destructive actions.                                                        |
| autonomous | Allow approved non-destructive actions, but still block destructive actions without explicit confirmation. |

### 21.5 Destructive Action Policy

Always require explicit approval for:

- Recursive delete.
- Database drop/truncate/delete-many.
- Force push.
- Credential export.
- Sending email or external side-effect action.
- Changing production infrastructure.

---

## 22. Logging, Monitoring & Cost

### 22.1 Existing Logs

Existing log categories:

- `AGENT_REQUEST`
- `CONVERSATION_HISTORY`
- `TOOL_CALL`
- `TOOL_RESULT`
- `AI_RESPONSE`
- `AGENT_COMPLETION`
- `AGENT_ERROR`
- `GEMINI_API_CALL`
- `GEMINI_API_RESPONSE`
- `CONVERSATION_SAVE`

### 22.2 Planned Logs

- `PROVIDER_REQUEST`
- `PROVIDER_RESPONSE`
- `TERMINAL_SPAWN`
- `TERMINAL_EXEC`
- `APPROVAL_REQUEST`
- `APPROVAL_RESULT`
- `MCP_CONNECT`
- `MCP_TOOL_CALL`
- `AGENT_MESSAGE`
- `RLM_ITERATION`
- `RLM_COMPLETE`
- `COST_RECORD`
- `CREDENTIAL_ACCESS`

### 22.3 Cost Tracking

Each model call should record:

- Provider.
- Model.
- Agent.
- Project/task.
- Input tokens.
- Output tokens.
- Estimated cost.
- Timestamp.

### 22.4 Observability UI

Future dashboard:

- Cost per project.
- Cost per agent.
- Tool call counts.
- Failure rate.
- Average response time.
- RLM iteration count.

---

## 23. Performance Guidelines

### 23.1 Context Management

- Limit recent conversation history by message count and token estimate.
- Summarize older conversations into memory.
- Do not load large files automatically.
- Use search/list tools before read file.

### 23.2 File Limits

Current file read limit: 100 KB.  
Future: configurable per project.

### 23.3 Tool Execution

- Terminal commands should have timeout.
- Search should ignore heavy directories like `node_modules`, `.git`, build output.
- MCP calls should have timeout and retry policy.

### 23.4 Parallel Agents

- Default max concurrent executors: 3.
- Configurable max: 5.
- Use `Promise.allSettled()`.
- Always stream progress to UI.

---

## 24. Ask Mode & Debug Mode Specification

### 24.1 Mode Definitions

- **Agent Mode**: Default mode where the agent can execute plans autonomously using write/terminal tools.
- **Ask Mode**: Pure question-answering mode designed for code consultation without modifications to the filesystem or terminal executions. It blocks all write/execution tools for safety.
- **Debug Mode**: Deep investigation mode that automatically enables enhanced logging and focuses searches on error tracking, call stacks, and server logs.
- **Plan Mode**: Architecture planning mode where the agent is prohibited from changing code directly and must generate an implementation plan document first for user approval.

### 24.2 Mode Capability Matrix

| Capability    | Agent Mode | Ask Mode | Debug Mode          | Plan Mode             |
| ------------- | ---------- | -------- | ------------------- | --------------------- |
| Read Files    | Allowed    | Allowed  | Allowed             | Allowed               |
| Write Files   | Allowed    | Blocked  | Blocked             | Blocked               |
| Terminal Exec | Allowed    | Blocked  | Allowed (read-only) | Blocked               |
| Search Code   | Allowed    | Allowed  | Allowed             | Allowed               |
| Write Memory  | Allowed    | Blocked  | Blocked             | Allowed (plan memory) |

---

## 25. Artifact System Requirements (What & Why)

### 25.1 Overview

The artifact system provides a separate preview panel for non-conversational documents generated by the assistant. This decouples the chat interaction flow from generated technical documents like implementation plans, Mermaid diagrams, file patches, and analysis reports.

### 25.2 Key Requirements

- **Rich Preview**: Display premium visual rendering for markdown files, charts, tables, and Mermaid diagrams.
- **Navigation Efficiency**: File links in assistant documents are clickable to instantly highlight files in the user's editor or preview panel.
- **Feedback Loop**: Provide direct action buttons (e.g. "Proceed" or "Apply") on plan or patch documents to facilitate integrated execution.

---

## 26. Multi-Agent Orchestration (What & Why)

### 26.1 Planner-Worker Hierarchy

The system must handle complex tasks by distributing the workload to multiple sub-agents:

- **Planner (Orchestrator)**: High-level agent (using an intelligent/powerful model) tasked with decomposing tasks, analyzing dependencies, calling workers, and synthesizing the final answer.
- **Worker (Executor)**: Low-level agent (using a fast/cheap model) with a restricted toolset executed sequentially or in parallel in isolated contexts to optimize token usage and costs.

---

## 27. Reliability & Failover Requirements

### 27.1 Fallback Chain

- If the primary LLM provider encounters API call failures (rate limit, server 5xx errors, timeouts), the system must automatically failover to backup providers instantly without disrupting the active chat session.

### 27.2 Host Health Tracker

- Monitor average response times and success rates of API calls per provider in real-time to assist in smart routing decisions.

---

## 28. Cost & Token Usage Visibility

### 28.1 UI Cost Indicator

- Provide users with token cost estimates (input & output) for each session or model used to prevent "silent burn" of API budgets.

### 28.2 Budget Enforcement

- Hard and soft caps on token budgets per turn to prevent agents from entering infinite loops or consuming excessive tokens unintentionally.

---

## 29. Workspace Memory & Knowledge Base

### 29.1 Persistence Model

- Persist a concise understanding of the workspace per project in key-value format inside SQLite to maintain long-term context beyond chat history limits.

### 29.2 User Control

- Allow users to view, edit, and delete workspace memories via the Settings UI.

---

## 30. Roadmap

### Phase 1 — Foundation: Complete

Completed:

- Electron + React + TypeScript foundation.
- Tailwind UI base.
- SQLite persistence.
- IPC bridge.
- API key storage.
- Zustand state.

### Phase 2 — Gemini-first AI Runtime: Complete

Completed:

- Gemini API integration.
- Model selection.
- Agent execution.
- Tool calling.
- Filesystem and git tools.
- Conversation context memory.
- Tool call persistence and UI visibility.

### Phase 3A — Artifact System & Rich Renderer: Partial Complete

Completed:

- ✅ Markdown renderer dipecah agar dapat mendispatch fenced block visual secara terpisah.
- ✅ Mermaid fenced block preview langsung di chat.
- ✅ Structured chart preview untuk `chart` / `chartjs` menggunakan `ChartSpecV1`.
- ✅ Rich preview shell: preview/source/data, warning/error state, fullscreen inspect, dan export.
- ✅ Dynamic import untuk Mermaid dan Chart visualizer agar tidak membebani initial chat bundle.
- ✅ Theme integration untuk Mermaid dan Chart melalui semantic design tokens.
- ✅ System prompt guidance agar agent dapat menghasilkan Mermaid dan chart sesuai kontrak renderer.

Goals (Remaining):

- Artifact save/list/get/delete.
- Artifact detection/extraction dari AI response dan tool call.
- Artifact Library full-page.
- Right workspace panel side-by-side untuk Artifact/Terminal.
- Save as Artifact dari rich preview dan response candidate.
- Reuse renderer yang sama pada Artifact preview surface.

Why next:

- Rich preview foundation sudah ada, sehingga Artifact System dapat dibangun di atas renderer yang sama.
- High user value karena mengubah preview yang sudah ada menjadi deliverable workspace yang persisten.
- Directly supports artifact-first philosophy tanpa mengulang kerja renderer.

### Phase 3B — Terminal MVP: Complete

Completed:

- ✅ PTY manager dengan node-pty di main process.
- ✅ UI terminal berbasis xterm.js dengan dukungan resize, fit addon, dan copy-paste.
- ✅ Spawn, write, data stream, resize, dan kill proses shell.
- ✅ Sesi tab terminal terkelompok per proyek beserta penamaan kustom.
- ✅ Fitur rename via double-tap / double-click dan hover edit pencil icon.
- ✅ Integrasi panel terminal samping kanan di obrolan chat dengan pintasan keyboard `Ctrl + \`` dan seleksi sesi pintar (`SelectTerminalModal`).
- ✅ Penyimpanan metadata sesi terminal (id, shell, cwd, title, status, started_at, ended_at) di SQLite database.

### Phase 3C — Tool Expansion & Safety Approval: Complete

Completed:

- ✅ Penambahan terminal tools untuk AI Agent (`terminal_exec`, `terminal_list_sessions`, `terminal_read_output`, `terminal_send_input`).
- ✅ Sistem otorisasi keamanan 3-tingkat berdasarkan `safety_mode` agen (`safe`, `approval`, `autonomous`).
- ✅ Dialog modal persetujuan perintah terminal (`ApprovalModal.tsx`) sebelum eksekusi dilakukan oleh agen.
- ✅ Integrasi alur persetujuan berbasis promise di IPC untuk memblokir/melanjutkan eksekusi berdasarkan masukan pengguna.
- ✅ Pencatatan status persetujuan agen.

### Phase 4 — Provider Gateway & Multi-provider: Partial Complete

Goals (Completed):

- ✅ Extract Gemini call behind ProviderGateway.
- ✅ Add provider settings UI (API key management).
- ✅ Add OpenAI provider.
- ✅ Add OpenRouter provider with 357+ models.
- ✅ Add custom models support with provider routing.
- ✅ Add model context window metadata display.
- ✅ Filter models by active API keys.
- ✅ Dynamic provider labels in UI.

Goals (Remaining):

- Add Anthropic provider.
- Add Ollama/local provider.
- Add default model per agent role.
- Start cost metadata tracking.
- Provider-specific safety rules.

### Phase 5 — Plugin & MCP Registry

Goals:

- MCP client SDK integration.
- Plugin manifest install.
- Plugin list/connect/disconnect UI.
- MCP tool bridge into ToolRegistry.
- Built-in plugin presets: Context7, Exa, GitHub, Notion.
- Per-plugin credential metadata.

### Phase 6 — Multi-agent Orchestration

Goals:

- Event bus.
- AgentMessage protocol.
- Planner -> Executor assignment.
- Broadcast mode.
- Parallel executor execution.
- Reviewer/Monitor validation.
- Task-level activity feed.

### Phase 7 — RLM, Cost Optimization & Advanced Polish

Goals:

- Optional RLM engine.
- RLM iteration UI.
- Cost tracking dashboard.
- Smart model router by task complexity.
- Workflow templates.
- Large codebase performance optimization.
- Export/import workspace config.

---

## 31. Success Metrics

### 25.1 Technical Metrics

- App launches without runtime error.
- TypeScript check passes.
- Production build passes.
- Agent response streams reliably.
- Tool calls are persisted and visible.
- Conversation history survives restart.
- Project persistence survives restart.
- Artifact save/load works.
- Mermaid and chart previews render without breaking the chat experience.
- Terminal command output streams with low latency.

### 25.2 Product Metrics

- User can create project and ask agent about codebase within 2 minutes.
- User can save AI-generated Markdown/Mermaid artifact without copy-paste.
- User can read Mermaid/chart previews inline in chat before saving them as artifacts.
- User can switch models/providers without changing workflow.
- User can understand what tool/command agent ran.
- User can approve/reject risky actions confidently.

### 25.3 Quality Metrics

- No secret values in logs.
- No path traversal outside project root.
- No destructive command without approval.
- No provider-specific logic leaking into UI or AgentRuntime after ProviderGateway.
- No unbounded conversation context growth.

---

## 32. Risks & Mitigations

### Risk 1 — Over-complexity Too Early

Risk: RLM, MCP, multi-provider, terminal, and multi-agent orchestration can make the app unstable if built simultaneously.

Mitigation:

- Use phased roadmap.
- Finish artifact and terminal MVP first.
- Keep RLM optional and late-stage.

### Risk 2 — Provider SDK Differences

Risk: Gemini/OpenAI/Anthropic handle messages, tool calls, streaming, and token usage differently.

Mitigation:

- Build ProviderGateway before adding providers.
- Normalize messages and tool call format internally.
- Add provider-specific adapter tests.

### Risk 3 — Unsafe Tool Execution

Risk: Agent may modify/delete files or run destructive commands.

Mitigation:

- Tool permission system.
- Safety classifier.
- Explicit approval for risky actions.
- Audit logs.

### Risk 4 — Context Window Growth

Risk: Conversation history and workspace context exceed token limit.

Mitigation:

- Cap recent messages.
- Summarize older history.
- Use retrieval and memory tools.
- Let user clear/prune history.

### Risk 5 — Terminal Persistence Expectations

Risk: Users expect full terminal process restore after restart, which is difficult across OS/process lifecycle.

Mitigation:

- Start with session metadata and attach/detach.
- Clearly show when process ended.
- Store logs and cwd.
- Implement best-effort resume only later.

### Risk 6 — Plugin Security

Risk: MCP plugins can access network, files, or credentials.

Mitigation:

- Capability disclosure before install.
- Per-agent enablement.
- Credential scoping.
- Disable/uninstall controls.
- Tool call audit trail.

---

## 33. Development Guidelines

### 27.1 Source of Truth

This file, `PRD-final.md`, is the unified PRD and should be used as the product/architecture reference going forward.

`ISSUES.md` remains the execution task tracker.

### 27.2 Local-only Files

Per `AGENTS.md`, these files are local-only and should not be pushed:

- `PRD.md`
- `PRD-v2.md`
- `PRD-final.md`
- `ISSUES.md`
- `.kiro/settings/mcp.json`

`AGENTS.md` should remain version-controlled.

### 27.3 Implementation Rules

- Prefer root-cause fixes over workarounds.
- Keep `ipc.ts` thin over time.
- Add tests or verification steps for each feature.
- Maintain path safety for all file tools.
- Never expose secrets to renderer/logs.
- Add approval for write/terminal/destructive actions.
- Update `ISSUES.md` when feature status changes.

---

## 34. Immediate Next Actions

Recommended next implementation sequence:

1. Implement Artifact persistence layer (`ArtifactService`, filesystem storage, SQLite metadata, IPC CRUD).
2. Implement `Save as Artifact`, artifact reference cards, and candidate extraction from rich preview / long-form responses.
3. Implement Artifact Library full-page and right workspace panel Artifact mode by reusing existing rich preview renderer.
4. Refactor `agent:execute` into service modules before major runtime expansion.
5. Implement terminal session log persistence to file/DB (history restoration after restart).
6. Implement Anthropic and Ollama/local providers in ProviderGateway.

---

## 35. References

- Electron Documentation: https://www.electronjs.org/docs
- Google Gemini API: https://ai.google.dev/
- OpenAI API: https://platform.openai.com/docs/
- Anthropic API: https://docs.anthropic.com/
- Model Context Protocol: https://modelcontextprotocol.io/
- React Documentation: https://react.dev/
- Tailwind CSS: https://tailwindcss.com/
- Zustand: https://github.com/pmndrs/zustand
- better-sqlite3: https://github.com/WiseLibs/better-sqlite3
- node-pty: https://github.com/microsoft/node-pty
- Mermaid.js: https://mermaid.js.org/

---

## 36. Document History

| Version | Date       | Changes                                                                                                                                                                                                                                                                  |
| ------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.0.0   | 2026-05-15 | Initial PRD: Gemini-first AI Workspace Desktop App                                                                                                                                                                                                                       |
| 2.0.0   | 2026-05-15 | Added multi-agent hierarchy, RLM, terminal credential injection, plugin registry, cost tracking                                                                                                                                                                          |
| 2.1.0   | 2026-05-16 | Unified PRD.md and PRD-v2.md into one consistent source of truth; added ProviderGateway, phased roadmap, current implementation status, artifact-first priorities, terminal safety, and RLM optionality                                                                  |
| 2.2.0   | 2026-05-20 | Updated Phase 4 status: ProviderGateway implemented with Gemini, OpenAI, OpenRouter (357+ models). Added custom models, context window metadata, cancel button, provider filtering. Phase 4 now partial complete.                                                        |
| 2.3.0   | 2026-06-01 | Updated Phase 3B & 3C status to Complete: xterm.js terminal integration, project PTY, double-click/pencil rename, chat terminal sidebar panel with `Ctrl + \`` shortcut, active session selector dialog, agent terminal tools, and safety command approval modal gate.   |
| 2.4.0   | 2026-06-08 | Updated Phase 3A to partial complete: Mermaid and structured chart rich previews are now part of the chat renderer, stack updated from Recharts to Chart.js + react-chartjs-2, and the next Phase 3A focus is artifact persistence, library, and side-by-side workspace. |

---

**Document Status:** Active  
**Next Update:** After Artifact persistence and side-by-side workspace panel are complete
