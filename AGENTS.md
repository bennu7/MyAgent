# AGENTS.md — Panduan Pengembangan MyAgent

> File ini adalah dokumentasi persistent untuk pengembangan MyAgent. Selalu referensikan ke `PRD.md` dan `ISSUES.md` untuk requirement detail dan tracking task.

---

## ⚠️ PENGINGAT KRITIS

### File yang TIDAK Boleh Di-Push

File-file berikut adalah **LOCAL ONLY** dan **TIDAK BOLEH** di-commit ke git:

- `ISSUES.md` — Development task tracking (referensi lokal)
- `.kiro/settings/mcp.json` — MCP server configuration dengan API credentials

File-file ini sudah ada di `.gitignore` dan akan diabaikan oleh git. Jika tidak sengaja di-commit, akan dihapus di commit cleanup berikutnya.

### File yang HARUS Di-Push

- `AGENTS.md` — **HARUS** di-push ke repository sebagai dokumentasi team development

---

## 📋 Panduan Commit Message

Semua commit harus menggunakan **Bahasa Inggris Profesional** dengan deskripsi yang jelas dan ringkas, serta hindari footer bawaan AI Agent apapun. Ikuti pola-pola berikut:

### Tipe Commit

#### 1. Feature (Fitur baru)

```
feat: add git tools for AI agent

Introduces five git tools enabling the AI agent to query repository state:
- gitStatus: display modified, staged, and untracked files
- gitLog: retrieve commit history with author and timestamp
- gitDiff: show uncommitted changes (optionally for specific files)
- gitBranch: list local and remote branches
- gitRemote: display remote repository configuration

Each tool includes error handling for missing git installation or
non-git directories, enabling users to ask the agent about git
operations without receiving generic fallback responses.
```

#### 2. Bug Fix (Perbaikan bug)

```
fix: implement cascade delete for project deletion

Resolves foreign key constraint violations when deleting projects by:
- Deleting associated conversations before project deletion
- Deleting associated artifacts before project deletion
- Adding error handling and logging for delete operations

This ensures data integrity and prevents orphaned records in the database.
```

#### 3. Refactor (Penyusunan ulang kode)

```
refactor: consolidate agent tool definitions

Extract tool declarations from multiple files into centralized
tool registry for better maintainability and consistency.
```

#### 4. Documentation (Dokumentasi)

```
docs: update API documentation for IPC handlers

Add comprehensive JSDoc comments and usage examples for all
IPC handler functions in main process.
```

#### 5. Chore (Maintenance, cleanup)

```
chore: remove PRD, ISSUES, and MCP config from version control

Remove sensitive and documentation files from git tracking:
- PRD.md: Product requirements document (local reference only)
- ISSUES.md: Development tracking (local reference only)
- .kiro/settings/mcp.json: MCP server configuration with credentials

These files are now ignored by .gitignore and will not be tracked
in future commits. Existing local copies are preserved.
```

#### 6. Performance (Optimasi performa)

```
perf: optimize agent tool execution with caching

Implement memoization for frequently accessed file operations
to reduce redundant I/O and improve response time.
```

### Struktur Commit Message

```
<type>: <subject line - max 50 chars>

<body - detailed explanation, wrapped at 72 chars>
<blank line>
<additional context or breaking changes if needed>
```

**Aturan:**

- Subject line: imperative mood ("add" bukan "added"), lowercase, tanpa titik
- Body: jelaskan WHAT dan WHY, bukan HOW
- Ringkas tapi informatif
- Referensikan nomor issue jika ada: `Closes #123`

---

## 🗂️ Struktur Project

```
MyAgent/
├── src/
│   ├── main/              ← Electron main process
│   │   ├── index.ts       ← App entry point
│   │   ├── ipc.ts         ← IPC handler registry
│   │   ├── db.ts          ← SQLite setup & migrations
│   │   ├── safe-storage.ts ← API key encryption
│   │   └── tools.ts       ← Filesystem & git tools
│   ├── preload/           ← IPC bridge (security layer)
│   │   └── index.ts       ← Expose API to renderer
│   └── renderer/          ← React frontend
│       └── src/
│           ├── components/ ← React components
│           │   ├── chat/   ← Chat screen components
│           │   ├── dropdowns/ ← Shared dropdown components
│           │   └── settings/ ← Settings UI (theme, etc.)
│           ├── hooks/      ← Custom React hooks
│           │   ├── chat/   ← Chat-specific orchestration hooks
│           │   ├── useStores.ts ← Store bindings
│           │   └── useTheme.ts ← Theme selector hook
│           ├── lib/
│           │   └── theme/  ← Theme system
│           │       ├── theme-types.ts ← Theme type, registry, utils
│           │       └── mermaid-theme.ts ← Mermaid CSS bridge
│           ├── stores/     ← Zustand state management
│           ├── styles/
│           │   ├── index.css ← Tailwind v4 @theme + @custom-variant
│           │   └── themes.css ← CSS variable definitions per theme
│           └── types/      ← Renderer-only shared types
├── packages/
│   ├── shared/            ← Shared types & utilities
│   │   └── src/types/ipc.d.ts ← IPC type definitions
│   ├── agents/            ← Agent runtime (future)
│   ├── event-bus/         ← Event system (future)
│   └── plugin-sdk/        ← MCP plugin system (future)
├── PRD.md                 ← ✅ PUSH - Product spec
├── ISSUES.md              ← ⚠️ LOCAL ONLY - Task tracking
└── AGENTS.md              ← ✅ PUSH - Development guide
```

---

## 📊 Status Fase Pengembangan

### Phase 1: Foundation ✅ SELESAI

- [x] ISSUE-001: Scaffold Electron + electron-vite
- [x] ISSUE-002: Setup Tailwind CSS + Dark Theme
- [x] ISSUE-003: Konfigurasi Native Modules
- [x] ISSUE-004: Setup SQLite Database
- [x] ISSUE-005: Setup IPC Bridge (Preload Script)
- [x] ISSUE-006: API Key Management (safeStorage)
- [x] ISSUE-007: Zustand Store + IPC Sync

**Status:** Semua foundation work selesai. App boot dengan sukses dengan database dan IPC bridge.

---

### Phase 2: AI Runtime ✅ SELESAI

#### ISSUE-008: Integrasi Vercel AI SDK + Gemini

**Status:** ✅ SELESAI

- Gemini API integration berfungsi
- Dynamic model selection implemented
- Agent execution dengan function calling support

#### ISSUE-009: Tool System

**Status:** ✅ SELESAI (Partial - Filesystem & Git Tools)

- Filesystem tools: `readFile`, `listFiles`, `searchCode` (all file types supported)
- Git tools: `gitStatus`, `gitLog`, `gitDiff`, `gitBranch`, `gitRemote`
- Path traversal security implemented
- Error handling untuk missing tools
- **searchCode now supports all file types** — No file type filter, searches in any file (.go, .rs, .java, .sql, Dockerfile, Makefile, etc.)

**Langkah Berikutnya:**

- Tambah memory tools (`readMemory`, `writeMemory`)
- Tambah terminal execution tool (`executeCommand`)

#### ISSUE-010: Agent Registry

**Status:** 🔲 BELUM DIKERJAKAN

- Agents sudah di-seed di database (Planner, Executor, Reviewer)
- Butuh CRUD IPC handlers

#### ISSUE-011: Agentic Loop (ReAct Pattern)

**Status:** ✅ SELESAI

- Multi-step tool calling implemented
- Max 20 steps per execution
- Function calling support via Gemini
- Final response extraction when last response only contains function calls

#### ISSUE-012: Model Router

**Status:** ✅ SELESAI

- Dynamic model selection per agent
- Support gemini-2.5-flash, gemini-3.0-flash-preview, gemini-3.1-pro-preview, etc.

#### ISSUE-013: Event Bus

**Status:** 🔲 BELUM DIKERJAKAN

- Diperlukan untuk agent-to-agent communication

#### ISSUE-014: System Prompt Builder

**Status:** ✅ SELESAI

- Reads workspace memory dan architecture files
- Injects context ke system prompt
- Support project-specific instructions

#### ISSUE-000: Context Memory (NEW)

**Status:** ✅ SELESAI

- Conversation history loading from database
- User message saved BEFORE loading history
- Gemini API role conversion: 'assistant' → 'MODEL'
- Max 20 messages history limit
- AI Agent now remembers previous conversations

**Files Modified:**

- `src/main/ipc.ts` - Added context memory loading logic (section 3b)

---

### Phase 3: Workspace 🔄 SEDANG BERJALAN

#### ISSUE-015: Terminal Daemon (PTY Manager)

**Status:** 🔲 BELUM DIKERJAKAN

- Kritis untuk persistent terminal sessions

#### ISSUE-016: Terminal UI (xterm.js)

**Status:** 🔲 BELUM DIKERJAKAN

- UI component untuk terminal rendering

#### ISSUE-017: Terminal Session Persistence

**Status:** 🔲 BELUM DIKERJAKAN

- State serialization dan restore

#### ISSUE-018: Markdown Editor Workspace

**Status:** 🔲 BELUM DIKERJAKAN

- Editor dengan preview

#### ISSUE-019: Mermaid Diagram Preview

**Status:** 🔲 BELUM DIKERJAKAN

- Real-time diagram rendering

#### ISSUE-020: Artifact System

**Status:** 🔲 BELUM DIKERJAKAN

- CRUD untuk artifacts (markdown, diagrams, etc.)

#### ISSUE-021: Safety / Approval System

**Status:** 🔲 BELUM DIKERJAKAN

- 3-tier safety mode untuk tool execution

#### ISSUE-022: Agent ↔ Terminal Integration

**Status:** 🔲 BELUM DIKERJAKAN

- Agents bisa execute commands di terminal

---

### Phase 4: Plugin & MCP 🔲 BELUM DIMULAI

- ISSUE-023: MCP Client SDK Integration
- ISSUE-024: MCP ↔ AI Tool Bridge
- ISSUE-025: Plugin Manifest System
- ISSUE-026: Plugin UI

---

### Phase 5: UI Polish ✅ PARTIAL COMPLETE

- [x] ISSUE-027: Main Layout Shell ✅
- [x] ISSUE-028: Agent Dock & Chat Panel ✅ (with streaming, markdown rendering, syntax highlighting)
- [x] ISSUE-029: Project Management UI ✅
- [x] ISSUE-031: Project Management & Persistence ✅

#### New UI Improvements (Phase 1)

**Status:** ✅ SELESAI

- MarkdownResponse component dengan syntax highlighting
- Code block copy button dengan "✓ Copied!" feedback
- ToolCallsAccordion untuk visualisasi tool calls
- Keyboard shortcuts: Cmd/Ctrl + +/- untuk zoom
- Better copy button UX dengan visual feedback

---

## 🔧 Detail Implementasi Kunci

### IPC Handler Pattern

Saat menambah IPC handler baru, ikuti pola ini:

```typescript
// Di src/main/ipc.ts
ipcMain.handle('feature:action', async (_, payload) => {
  try {
    // Validasi input
    if (!payload.required_field) {
      throw new Error('Missing required field')
    }

    // Perform action
    const result = await performAction(payload)

    // Return result
    return { success: true, data: result }
  } catch (error: unknown) {
    console.error('Handler error:', error)
    throw error
  }
})
```

### Tool Implementation Pattern

Saat menambah tool baru ke `src/main/tools.ts`:

```typescript
// 1. Tambah ke FILESYSTEM_TOOL_DECLARATIONS
{
  name: 'toolName',
  description: 'Clear description of what tool does',
  parameters: {
    type: Type.OBJECT,
    properties: {
      param1: {
        type: Type.STRING,
        description: 'Parameter description'
      }
    },
    required: ['param1']
  }
}

// 2. Tambah handler di executeFilesystemTool()
case 'toolName': {
  try {
    const param1 = String(args.param1 ?? '')
    if (!param1) return { error: 'Parameter "param1" is required' }

    // Tool logic here
    const result = await doSomething(param1)

    return { success: true, result }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}
```

### Database Query Pattern

Saat query database di IPC handlers:

```typescript
// Gunakan prepared statements untuk prevent SQL injection
const result = db.prepare('SELECT * FROM table WHERE id = ?').get(id)

// Untuk multiple operations, gunakan transactions
const transaction = db.transaction((data) => {
  db.prepare('DELETE FROM related WHERE parent_id = ?').run(data.id)
  db.prepare('DELETE FROM table WHERE id = ?').run(data.id)
})
transaction({ id: someId })
```

### Renderer Feature Module Pattern

Saat memecah UI renderer yang besar, gunakan pola feature folder:

```txt
src/renderer/src/
├── components/
│   └── chat/
│       ├── ChatPanel.tsx           # Orchestrator layout
│       ├── ChatTopBar.tsx          # Header actions
│       ├── ChatInputBar.tsx        # Textarea, dropdowns, send/cancel
│       ├── ChatMessageList.tsx     # Scroll area and empty/loading states
│       ├── MessageItem.tsx         # Single message bubble
│       └── TokenUsageIndicator.tsx # Context/token display
├── hooks/
│   └── chat/
│       ├── useAgentExecution.ts    # Streaming, cancel, IPC listeners
│       ├── useChatToolCalls.ts     # Historical + live tool calls map
│       └── useSessionTokens.ts     # Session base and draft token estimate
└── types/
    └── chat.ts                     # Renderer-only Message/ToolCall types
```

Aturan ownership:

- `components/chat/ChatPanel.tsx` harus tetap menjadi orchestrator tipis untuk wiring hooks dan sub-komponen.
- `hooks/chat/` menyimpan logic stateful khusus chat, terutama IPC listener, streaming, token estimate, dan tool-call loading.
- `types/chat.ts` adalah sumber tipe renderer untuk `Message`, `ToolCall`, dan tipe chat lain yang dipakai lintas component/hook.
- `packages/shared/src/types/` tetap khusus kontrak lintas proses seperti IPC/preload, bukan tipe UI renderer.
- Hindari mendefinisikan ulang interface chat lokal di component atau hook jika sudah tersedia di `types/chat.ts`.

### Theme System — Semantic Design Tokens

**PENTING:** Semua component renderer WAJIB menggunakan semantic token, bukan structural color classes.

```tsx
// ✅ BENAR — semantic token
<div className="bg-background text-foreground border-border" />

// ❌ SALAH — structural color
<div className="bg-zinc-950 text-zinc-100 border-zinc-800" />
```

#### Available Tokens

| Token                                                     | Usage                            | Example                       |
| --------------------------------------------------------- | -------------------------------- | ----------------------------- |
| `bg-background` / `text-foreground`                       | Root background & text           | App shell, modals             |
| `bg-panel` / `text-panel-foreground`                      | Secondary surface                | Sidebar, dropdown panels      |
| `bg-popover` / `text-popover-foreground`                  | Floating elements                | Tooltips, dropdowns           |
| `bg-muted` / `text-muted-foreground`                      | Subtle surfaces & secondary text | Headers, labels               |
| `border-border`                                           | Borders & dividers               | Cards, inputs, separators     |
| `bg-accent` / `text-accent-foreground`                    | Primary action color             | Buttons, active states        |
| `bg-destructive` / `text-destructive-foreground`          | Destructive actions              | Delete buttons, errors        |
| `bg-code` / `text-code-foreground` / `border-code-border` | Code blocks                      | Markdown, syntax highlighting |
| `bg-terminal` / `text-terminal-foreground`                | Terminal (future)                | PTY sessions                  |

#### Theme Files

- **`styles/themes.css`** — Defines CSS variables for `:root` (light), `[data-theme='dark']`, `[data-theme='dim']`. All values in HSL format.
- **`styles/index.css`** — Entry CSS with `@import 'tailwindcss'`, `@theme {}` mapping, `@custom-variant dark`.
- **`lib/theme/theme-types.ts`** — `Theme` type, `THEMES` registry, `resolveTheme()` and `applyTheme()` utilities.
- **`lib/theme/mermaid-theme.ts`** — Bridge to read CSS variables for Mermaid diagram theming.
- **`hooks/useTheme.ts`** — React hook that reads settings store and applies `data-theme` attribute.
- **`components/settings/ThemeSettings.tsx`** — Theme selector UI.

#### Rules

1. **Jangan pernah gunakan `bg-zinc-*`, `text-zinc-*`, `border-zinc-*`** di component. Gunakan semantic token.
2. **Warna status** (amber, red, green, blue, yellow) boleh digunakan langsung untuk semantic yang jelas (error, warning, success, info).
3. **Gradient atau efek spesial** (seperti `from-accent to-accent/70`) — gunakan `accent` token, bukan `emerald`.
4. **Inline styles** hanya untuk nilai dinamis (warna per-role, stroke SVG) yang tidak bisa didefinisikan di CSS variables.
5. **Jangan tambah CSS variable baru** tanpa mendaftarkannya di `@theme {}` di `index.css`.

---

### Memulai Development

1. **Baca requirement terlebih dahulu**

   ```bash
   # Buka PRD.md dan ISSUES.md untuk memahami apa yang harus dikerjakan
   cat PRD.md | less
   cat ISSUES.md | less
   ```

2. **Cek status saat ini**

   ```bash
   # Lihat issue mana yang selesai dan mana yang next
   grep "Status:" ISSUES.md | head -20
   ```

3. **Mulai dev server**

   ```bash
   bun run dev
   ```

4. **Buat changes dan test**

   ```bash
   # TypeScript check
   bun run typecheck

   # Build
   bun run build
   ```

### Sebelum Commit

1. **Verifikasi changes**

   ```bash
   git status
   git diff
   ```

2. **Check type errors**

   ```bash
   bun run typecheck
   ```

3. **Build successfully**

   ```bash
   bun run build
   ```

4. **Update ISSUES.md status** (jika applicable)
   - Ubah `Status: 🔲 BELUM DIKERJAKAN` menjadi `Status: ⚙️ SEDANG BERJALAN`
   - Ubah `Status: ⚙️ SEDANG BERJALAN` menjadi `Status: ✅ SELESAI` saat selesai
   - Tambah notes tentang apa yang di-implement

5. **Commit dengan message yang proper**
   ```bash
   git add <files>
   git commit -m "feat: clear description of changes"
   ```

### Jangan Pernah Push File Ini

```bash
# File-file ini akan di-reject jika di-push
ISSUES.md
.kiro/settings/mcp.json
```

Jika tidak sengaja di-add:

```bash
git rm --cached ISSUES.md .kiro/settings/mcp.json
git commit -m "chore: remove accidentally tracked files"
```

---

## 🐛 Debugging & Troubleshooting

### Tools yang Tersedia

Untuk debugging dan troubleshooting, gunakan tools berikut:

#### 1. Context7 (Documentation Lookup)

Gunakan untuk mencari dokumentasi library, framework, dan API:

```bash
# Contoh: Cari dokumentasi Vercel AI SDK
context7 "Vercel AI SDK function calling"

# Contoh: Cari dokumentasi Electron IPC
context7 "Electron ipcMain.handle pattern"

# Contoh: Cari dokumentasi better-sqlite3
context7 "better-sqlite3 prepared statements"
```

**Kapan gunakan Context7:**

- Mencari dokumentasi resmi library
- Memahami API signature dan usage
- Mencari best practices dari dokumentasi
- Troubleshoot error yang spesifik ke library

#### 2. Exa (Web Search)

Gunakan untuk mencari solusi dari web dan Stack Overflow:

```bash
# Contoh: Cari solusi untuk Electron IPC type safety
exa "Electron IPC TypeScript type safety"

# Contoh: Cari solusi untuk SQLite transaction
exa "better-sqlite3 transaction error handling"

# Contoh: Cari solusi untuk React state management
exa "Zustand store async data loading"
```

**Kapan gunakan Exa:**

- Mencari solusi untuk error yang tidak jelas
- Mencari best practices dari community
- Mencari contoh implementasi dari project lain
- Troubleshoot issue yang kompleks

### Common Issues & Solutions

#### Issue: Type Error di IPC Handler

```typescript
// ❌ SALAH - Type tidak match
ipcMain.handle('feature:action', async (_, payload: any) => {
  // ...
})

// ✅ BENAR - Type yang proper
ipcMain.handle('feature:action', async (_, payload: { id: string }) => {
  // ...
})
```

**Solusi:**

- Selalu define type di `packages/shared/src/types/ipc.d.ts`
- Update preload script dengan type yang sama
- Gunakan `bun run typecheck` untuk verify

#### Issue: SQLite Foreign Key Constraint

```
Error: FOREIGN KEY constraint failed
```

**Solusi:**

- Gunakan cascade delete untuk related records
- Implement transaction untuk atomic operations
- Cek ISSUES.md untuk contoh cascade delete pattern

#### Issue: Agent Tool Tidak Dipanggil

```
Agent tidak memanggil tool yang sudah di-define
```

**Solusi:**

- Verify tool ada di `FILESYSTEM_TOOL_DECLARATIONS`
- Verify tool handler ada di `executeFilesystemTool()` switch case
- Check console log untuk error message
- Verify project path di-pass dengan benar ke agent

#### Issue: Git Command Tidak Berfungsi

```
Error: Git repository tidak ditemukan
```

**Solusi:**

- Verify `cwd: projectRoot` di-pass ke execSync
- Verify project path adalah valid git repository
- Check git installation: `which git`
- Lihat error handling di git tools di `tools.ts`

### Debugging Tips

#### 1. Console Logging

```typescript
// Main process
console.log('Debug message:', variable)

// Visible di terminal saat run `bun run dev`
```

#### 2. SQLite Database Inspection

```bash
# Inspect database
sqlite3 ~/.myagent/data.db

# Query table
SELECT * FROM projects;
SELECT * FROM conversations;
```

#### 3. React DevTools

- Gunakan React DevTools extension di browser
- Inspect Zustand store state
- Check component re-renders

#### 4. Network Inspector

- Buka DevTools (F12)
- Check IPC calls di console
- Verify payload dan response

---

## 📚 File Kunci untuk Dipahami

### Core Architecture

- **`src/main/ipc.ts`** — Semua IPC handlers (entry point untuk main process logic)
- **`src/main/tools.ts`** — Filesystem dan git tools untuk AI agent
- **`src/main/db.ts`** — SQLite setup dan migrations
- **`src/preload/index.ts`** — Security bridge antara renderer dan main

### Frontend

- **`src/renderer/src/App.tsx`** — Main app component dan routing
- **`src/renderer/src/components/chat/ChatPanel.tsx`** — Chat interface orchestrator dengan agents
- **`src/renderer/src/components/chat/`** — Komponen UI chat modular
- **`src/renderer/src/hooks/chat/`** — Hook orchestration chat (streaming, token, tool calls)
- **`src/renderer/src/components/Sidebar.tsx`** — Project dan navigation sidebar
- **`src/renderer/src/stores/project-store.ts`** — Project state management

### Type Definitions

- **`packages/shared/src/types/ipc.d.ts`** — IPC API type definitions
- **`src/renderer/src/types/chat.ts`** — Renderer-only chat types (`Message`, `ToolCall`)

---

## 🎯 Task Priority Berikutnya

Berdasarkan progress saat ini, item priority tinggi berikutnya adalah:

1. **Artifact System (ISSUE-020)** — Store dan display generated artifacts (markdown, mermaid, patches)
2. **Mermaid Diagram Rendering (ISSUE-019)** — Real-time diagram rendering untuk mermaid code blocks
3. **Terminal Daemon (ISSUE-015)** — Diperlukan untuk persistent terminal sessions
4. **Terminal UI (ISSUE-016)** — Integrate xterm.js untuk terminal rendering
5. **Agent Registry CRUD (ISSUE-010)** — Allow managing agents dari UI
6. **Event Bus (ISSUE-013)** — Enable agent-to-agent communication

---

## 💡 Development Tips

### Debugging

- Gunakan `console.log()` di main process (visible di terminal)
- Gunakan React DevTools di renderer process
- Inspect SQLite database: `sqlite3 ~/.myagent/data.db`

### Testing IPC Handlers

- Add handler di `src/main/ipc.ts`
- Add type di `packages/shared/src/types/ipc.d.ts`
- Expose di `src/preload/index.ts`
- Call dari renderer: `window.api.feature.action()`

### Performance

- Gunakan git tools dengan `cwd: projectRoot` untuk ensure correct context
- Implement caching untuk frequently accessed files
- Gunakan debouncing untuk real-time updates (e.g., Mermaid preview)

### Long-term Improvements

#### Untuk Jangka Panjang

Beberapa improvement yang bisa dipertimbangkan untuk future versions:

1. **Streaming Response**
   - Implement streaming untuk agent responses
   - Real-time token streaming dari Gemini API
   - Better UX untuk long-running tasks

2. **Multi-Agent Orchestration**
   - Event bus untuk agent communication
   - Workflow automation (Planner → Executor → Reviewer)
   - Task queue system

3. **Advanced Terminal Features**
   - Terminal multiplexing (multiple tabs/panes)
   - Session recording dan replay
   - Command history dengan search

4. **Plugin Ecosystem**
   - MCP server integration
   - Custom tool creation
   - Plugin marketplace

5. **Performance Optimization**
   - Caching layer untuk frequent queries
   - Lazy loading untuk large files
   - Worker threads untuk heavy computation

6. **Security Enhancements**
   - Permission system per agent
   - Approval workflow untuk destructive operations
   - Audit logging untuk semua operations

---

## 📖 Referensi

- **PRD.md** — Spesifikasi produk lengkap dan vision
- **ISSUES.md** — Breakdown task detail dengan implementation steps
- **Vercel AI SDK** — https://sdk.vercel.ai/
- **Electron** — https://www.electronjs.org/docs
- **Zustand** — https://github.com/pmndrs/zustand
- **better-sqlite3** — https://github.com/WiseLibs/better-sqlite3
- **Context7** — Untuk dokumentasi library dan framework
- **Exa** — Untuk web search dan community solutions

---

## 🔄 Update File Ini

Saat menyelesaikan task atau menemukan pattern baru:

1. Update status di section "Status Fase Pengembangan"
2. Tambah implementation patterns baru ke "Detail Implementasi Kunci"
3. Update "Task Priority Berikutnya" berdasarkan progress
4. Keep file ini in sync dengan PRD.md dan ISSUES.md

**Last Updated:** 2026-05-25 (Chat renderer modular structure documented)
**Current Phase:** Phase 2 (AI Runtime) ✅ COMPLETE, Phase 3 (Workspace) 🔄 IN PROGRESS
**Next Focus:** Artifact System (ISSUE-020) + Mermaid Rendering (ISSUE-019)

---

## 📝 Phase 1 Summary (COMPLETED)

### What Was Accomplished

**Core Features:**

- ✅ Gemini API integration with streaming
- ✅ Conversation persistence with context memory
- ✅ Tool calling (agentic loop) with max 20 steps
- ✅ Workspace memory (.workspace/memory.md, architecture.md)
- ✅ SQLite database with proper migrations

**UI Components:**

- ✅ ChatPanel with message streaming
- ✅ MarkdownResponse with syntax highlighting
- ✅ ToolCallsAccordion for tool visualization
- ✅ Code block copy with visual feedback
- ✅ Responsive sidebar and layout

**Bug Fixes:**

- ✅ Copy button text extraction from highlighted code
- ✅ Context memory - AI remembers previous conversations
- ✅ AI response text extraction after tool execution
- ✅ Zoom shortcuts (Cmd/Ctrl +/-/0)

**Database:**

- ✅ Conversations table with history
- ✅ Tool calls table with tracking
- ✅ Projects and agents tables
- ✅ Cascade delete for data integrity

### Build Status

- ✅ TypeScript: No errors
- ✅ Build: Success
- ✅ All tests: Passing

### Known Limitations

- Terminal daemon not yet implemented (Phase 3)
- Artifact system not yet implemented (Phase 3)
- Event bus for agent communication not yet implemented (Phase 2)
- Plugin/MCP system not yet implemented (Phase 4)
