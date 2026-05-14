# ISSUES — MyAgent MVP Development

> Panduan step-by-step untuk AI Agent junior. Kerjakan secara berurutan. Gunakan **Bun** sebagai package manager dan executor. Semua instruksi dalam bahasa Indonesia.

---

## Phase 1 — Foundation

### ISSUE-001: Scaffold Electron + electron-vite ✅ SELESAI

**Status:** ✅ Selesai

Project sudah di-scaffold menggunakan `electron-vite` dengan React + TypeScript. `bun run dev` berjalan normal.

---

### ISSUE-002: Setup Tailwind CSS + Dark Theme ✅ SELESAI

**Status:** ✅ Selesai

Tailwind CSS sudah terkonfigurasi dengan dark theme (zinc-950 background, emerald accent). CSS variables dan `@layer base` sudah di-setup di `index.css`.

---

### ISSUE-003: Konfigurasi Native Modules ✅ SELESAI

**Status:** ✅ Selesai

`better-sqlite3` dan `node-pty` sudah di-install, dikonfigurasi sebagai `external` di rollupOptions, dan `asarUnpack` sudah di-set di electron-builder config.

---

### ISSUE-004: Setup SQLite Database ✅ SELESAI

**Status:** ✅ Selesai

File: `src/main/db.ts`

Database SQLite sudah diinisialisasi di `~/.myagent/data.db` dengan WAL mode. Migration system berjalan. Tabel yang sudah dibuat: `projects`, `agents`, `terminal_sessions`, `artifacts`, `conversations`, `plugins`, `workspace_memory`. Default agents (Planner, Executor, Reviewer) sudah di-seed.

---

### ISSUE-005: Setup IPC Bridge (Preload Script) ✅ SELESAI

**Status:** ✅ Selesai

File: `src/preload/index.ts`, `src/main/ipc.ts`, `packages/shared/src/types/ipc.d.ts`

Typed preload script dengan `contextBridge.exposeInMainWorld`. Channel groups: `terminal`, `agent`, `db`, `settings`. IPC handlers terdaftar di `ipc.ts`. Type definitions di `ipc.d.ts`.

---

### ISSUE-006: API Key Management (safeStorage) ✅ SELESAI

**Status:** ✅ Selesai

File: `src/main/safe-storage.ts`, `src/renderer/src/components/SettingsModal.tsx`

API Key disimpan terenkripsi via `safeStorage`. Aksesibel melalui modal Pengaturan (bukan halaman terpisah). User bisa set/ganti API key kapan saja. Handle edge case file kosong.

**Catatan penting untuk agent:**

- App TIDAK memiliki halaman API Key setup terpisah
- Saat pertama kali buka, app langsung masuk ke workspace/chat
- Jika API Key belum diatur, ada warning di sidebar dan CTA di chat panel
- User mengatur API Key via tombol ⚙️ Pengaturan di sidebar bawah → modal popup

---

### ISSUE-007: Zustand Store + IPC Sync ✅ SELESAI

**Status:** ✅ Selesai

File: `src/renderer/src/stores/` (settings-store, project-store, agent-store), `src/renderer/src/hooks/useStores.ts`

Store: `useSettingsStore`, `useProjectStore`, `useAgentStore`. Hooks: `useSettings()`, `useProjects()`, `useAgents()`. Data di-load dari IPC saat mount.

---

## Phase 2 — AI Runtime

### ISSUE-008: Integrasi Vercel AI SDK + Gemini

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Install dan konfigurasi Vercel AI SDK dengan Google Gemini provider di main process.

**Langkah:**

1. `bun add ai @ai-sdk/google zod`
2. Buat `packages/agents/src/ai-client.ts`:
   - Import `createGoogleGenerativeAI` dari `@ai-sdk/google`
   - Buat factory function `createAIClient(apiKey: string)` yang return Google provider instance
   - Buat fungsi `createAgentModel(apiKey: string, modelId: string)` yang return AI SDK model
3. Update `src/main/ipc.ts` — pada handler `agent:execute`:
   - Load API key dari `getApiKey()`
   - Jika tidak ada, throw error "API Key belum dikonfigurasi"
   - Buat model instance menggunakan `createAgentModel()`
   - Panggil `generateText()` dari `ai` package dengan model dan prompt
   - Return `result.text` ke renderer
4. Test: kirim prompt "Halo" dari chat UI, pastikan response muncul

**File yang perlu diubah:**

- [NEW] `packages/agents/src/ai-client.ts`
- [MODIFY] `src/main/ipc.ts` — handler `agent:execute`

**Hasil:** Chat bisa mengirim prompt ke Gemini dan menampilkan response.

---

### ISSUE-009: Tool System

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Buat tool definition system untuk agent menggunakan Vercel AI SDK `tool()`.

**Langkah:**

1. Buat `packages/agents/src/tools/index.ts` — export semua tools
2. Buat `packages/agents/src/tools/filesystem.ts`:
   - `readFile` — baca file, return isinya
   - `writeFile` — tulis file ke path
   - `listFiles` — list directory contents
3. Buat `packages/agents/src/tools/memory.ts`:
   - `readMemory` — baca `.workspace/memory.md`
   - `writeMemory` — tulis ke `.workspace/memory.md`
4. Buat `packages/agents/src/tools/search.ts`:
   - `searchCode` — grep pattern di codebase menggunakan child_process
5. Setiap tool menggunakan `zod` untuk schema dan `tool()` dari AI SDK
6. Buat `getToolsForAgent(agentConfig)` — filter tools berdasarkan agent permissions dari `agents.tools` JSON array

**File yang perlu dibuat:**

- [NEW] `packages/agents/src/tools/index.ts`
- [NEW] `packages/agents/src/tools/filesystem.ts`
- [NEW] `packages/agents/src/tools/memory.ts`
- [NEW] `packages/agents/src/tools/search.ts`

**Hasil:** Tools ter-register dan bisa digunakan oleh AI SDK `generateText()`.

---

### ISSUE-010: Agent Registry

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** CRUD management untuk agent configurations dari SQLite.

**Langkah:**

1. Buat `packages/agents/src/registry.ts`
2. Implement fungsi yang query SQLite via parameter `db` (better-sqlite3 instance):
   - `listAgents(db)` — `SELECT * FROM agents`
   - `getAgent(db, id)` — `SELECT * FROM agents WHERE id = ?`
   - `createAgent(db, agent)` — INSERT
   - `updateAgent(db, id, updates)` — UPDATE
   - `deleteAgent(db, id)` — DELETE
3. Agents sudah di-seed di migration 002 (Planner, Executor, Reviewer), jadi tidak perlu seed ulang
4. Register IPC handlers baru di `src/main/ipc.ts`:
   - `agent:list` → `listAgents(db)`
   - `agent:get` → `getAgent(db, id)`
   - `agent:create` → `createAgent(db, agent)`
   - `agent:update` → `updateAgent(db, id, updates)`
   - `agent:delete` → `deleteAgent(db, id)`
5. Update `src/preload/index.ts` dan `packages/shared/src/types/ipc.d.ts` dengan channel baru

**Hasil:** Agents bisa di-CRUD dari UI via IPC.

---

### ISSUE-011: Agentic Loop (ReAct Pattern)

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Implementasi execution loop untuk agent dengan multi-step tool calling.

**Langkah:**

1. Buat `packages/agents/src/executor.ts`
2. Implement fungsi `executeAgent(options)`:

   ```typescript
   import { generateText, isStepCount } from 'ai'

   async function executeAgent({ model, systemPrompt, prompt, tools, maxSteps = 10 }) {
     const result = await generateText({
       model,
       system: systemPrompt,
       prompt,
       tools,
       stopWhen: isStepCount(maxSteps)
     })
     return { text: result.text, steps: result.steps }
   }
   ```

3. Update handler `agent:execute` di `src/main/ipc.ts`:
   - Load agent config dari registry
   - Load tools yang sesuai dengan agent
   - Build system prompt
   - Panggil `executeAgent()`
   - Simpan conversation ke tabel `conversations`
   - Return response text
4. Untuk streaming (nanti):
   - Gunakan `streamText()` instead of `generateText()`
   - Kirim chunks via `event.sender.send('agent:stream', chunk)` dari main process

**Hasil:** Agent menerima prompt, memanggil tools multi-step, dan mengirim response ke UI.

---

### ISSUE-012: Model Router

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Route task ke model yang sesuai berdasarkan agent role.

**Langkah:**

1. Buat `packages/agents/src/router.ts`
2. Implement:
   ```typescript
   function getModelForAgent(agentConfig, aiClient) {
     // agentConfig.model berisi model ID dari database, contoh: 'gemini-3.1-pro'
     return aiClient(agentConfig.model)
   }
   ```
3. Integrasikan di `executeAgent()` — model dipilih berdasarkan agent config

**Hasil:** Setiap agent otomatis menggunakan model yang sesuai.

---

### ISSUE-013: Event Bus

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Buat typed event bus untuk komunikasi antar-agent di main process.

**Langkah:**

1. Buat `packages/event-bus/src/index.ts`
2. Implement TypedEventEmitter:

   ```typescript
   import { EventEmitter } from 'events'

   type EventMap = {
     'task:created': { taskId: string; description: string }
     'task:completed': { taskId: string; result: string }
     'agent:started': { agentId: string }
     'agent:stopped': { agentId: string }
   }

   class TypedEventBus {
     private emitter = new EventEmitter()
     emit<K extends keyof EventMap>(event: K, data: EventMap[K]) { ... }
     on<K extends keyof EventMap>(event: K, handler: (data: EventMap[K]) => void) { ... }
   }

   export const eventBus = new TypedEventBus()
   ```

3. Hubungkan ke agent executor: emit `agent:started` saat mulai, `agent:stopped` saat selesai

**Hasil:** Event bus singleton tersedia di main process.

---

### ISSUE-014: System Prompt Builder

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Builder yang menggabungkan workspace memory ke system prompt agent.

**Langkah:**

1. Buat `packages/agents/src/prompt-builder.ts`
2. Implement `buildSystemPrompt(agentConfig, projectPath)`:
   - Baca `{projectPath}/.workspace/memory.md` jika ada (gunakan `fs.readFileSync`)
   - Baca `{projectPath}/.workspace/architecture.md` jika ada
   - Gabungkan: `agentConfig.system_prompt` + memory context + architecture context + datetime
3. Integrasikan di `executeAgent()` — system prompt di-build sebelum panggil AI

**Hasil:** Agent memiliki workspace context saat dijalankan.

---

## Phase 3 — Workspace

### ISSUE-015: Terminal Daemon (PTY Manager)

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Buat terminal daemon sebagai process terpisah yang mengelola PTY sessions.

**Langkah:**

1. Buat `packages/terminal-engine/src/daemon.ts`
2. Daemon di-spawn oleh Main Process dengan env `ELECTRON_RUN_AS_NODE=1`
3. Komunikasi via Unix Domain Socket (`~/.myagent/terminal.sock`) dengan newline-delimited JSON
4. Implement commands: `spawn`, `write`, `resize`, `list`, `attach`, `detach`, `destroy`
5. Setiap session spawn `node-pty` dengan shell default user (`process.env.SHELL || '/bin/zsh'`)
6. Buat `packages/terminal-engine/src/client.ts` — client di Main Process untuk connect ke daemon
7. Jika daemon sudah running (socket exists), connect. Jika belum, spawn baru.

**Hasil:** Terminal sessions berjalan di daemon terpisah, survive app restart.

---

### ISSUE-016: Terminal UI (xterm.js)

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Integrasikan xterm.js di renderer sebagai terminal UI component.

**Langkah:**

1. `bun add @xterm/xterm @xterm/addon-fit @xterm/addon-web-links`
2. Buat `src/renderer/src/components/TerminalPane.tsx`
3. Initialize `Terminal` instance di `useEffect`, mount ke div ref
4. Hubungkan `term.onData` → `window.api.terminal.write(sessionId, data)`
5. Hubungkan `window.api.terminal.onData` → `term.write(data)`
6. Implement auto-resize via `FitAddon` + `ResizeObserver`
7. Support multiple terminal tabs (tab per session)
8. Import CSS: `import '@xterm/xterm/css/xterm.css'`

**Hasil:** Terminal interaktif berfungsi di dalam app.

---

### ISSUE-017: Terminal Session Persistence

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Implementasi state serialization dan restore untuk terminal sessions.

**Langkah:**

1. `bun add @xterm/headless @xterm/addon-serialize`
2. Di daemon: jalankan headless xterm per session untuk track state
3. Simpan state ke `~/.myagent/terminals/{sessionId}.json` periodik (5 detik)
4. Saat app reconnect: kirim serialized state ke renderer
5. Update tabel `terminal_sessions` di SQLite saat create/destroy

**Hasil:** Terminal state restore saat app dibuka ulang.

---

### ISSUE-018: Markdown Editor Workspace

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Editor markdown dengan preview di workspace area.

**Langkah:**

1. `bun add @uiw/react-md-editor`
2. Buat `src/renderer/src/components/MarkdownEditor.tsx`
3. Split view: editor kiri, preview kanan
4. Support save ke filesystem via `window.api.db.query` atau IPC baru
5. Integrasikan sebagai tab `artifacts` di workspace area

**Hasil:** User bisa edit dan preview markdown.

---

### ISSUE-019: Mermaid Diagram Preview

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Real-time Mermaid diagram rendering.

**Langkah:**

1. `bun add mermaid`
2. Buat `src/renderer/src/components/MermaidPreview.tsx`
3. Input: text mermaid. Output: rendered SVG
4. Auto-update saat text berubah (debounce 500ms)

**Hasil:** Mermaid syntax di-render real-time.

---

### ISSUE-020: Artifact System

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** CRUD system untuk artifacts.

**Langkah:**

1. Buat `packages/artifact-engine/src/index.ts`
2. Implement: `createArtifact()`, `getArtifact()`, `listArtifacts()`, `deleteArtifact()`
3. File disimpan di `{projectPath}/.workspace/artifacts/`
4. Metadata di SQLite tabel `artifacts`
5. Register IPC handlers
6. Buat `src/renderer/src/components/ArtifactList.tsx`

**Hasil:** Artifacts bisa di-create, list, dan preview.

---

### ISSUE-021: Safety / Approval System

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** 3-tier safety mode untuk tool execution.

**Langkah:**

1. Buat `packages/agents/src/safety.ts`
2. Definisikan blocked ops per mode (safe/approval/unrestricted)
3. `checkPermission(tool, args, safetyMode)` → `allowed | blocked | needs_approval`
4. Jika `needs_approval`: kirim IPC ke renderer, tampilkan `ApprovalModal.tsx`, tunggu response
5. Integrasikan di agent executor (wrap tool.execute)

**Hasil:** Destructive operations di-block atau butuh approval.

---

### ISSUE-022: Agent ↔ Terminal Integration

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Agent bisa menjalankan command di terminal.

**Langkah:**

1. Buat tool `executeCommand` di tool system
2. Kirim command ke daemon via Main Process
3. Capture output, return ke agent
4. Timeout 30 detik
5. Integrasikan dengan safety system

**Hasil:** Agent bisa run commands.

---

## Phase 4 — Plugin & MCP

### ISSUE-023: MCP Client SDK Integration

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Integrasikan MCP Client SDK.

**Langkah:**

1. `bun add @modelcontextprotocol/sdk`
2. Buat `packages/plugin-sdk/src/mcp-client.ts`
3. Implement `connectMCPServer(config)` — support stdio transport
4. Implement `listMCPTools(client)` dan `callMCPTool(client, name, args)`

**Hasil:** Bisa connect ke MCP server dan panggil tools.

---

### ISSUE-024: MCP ↔ AI Tool Bridge

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Adapter MCP tools → AI SDK tools.

**Langkah:**

1. Buat `packages/plugin-sdk/src/bridge.ts`
2. Implement `mcpToolToAITool(mcpTool, mcpClient)` — convert JSON Schema ke Zod, wrap execute
3. Merge plugin tools dengan built-in tools saat agent dijalankan

**Hasil:** MCP tools bisa digunakan agent via function calling.

---

### ISSUE-025: Plugin Manifest System

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** CRUD plugin configurations.

**Langkah:**

1. Buat `packages/plugin-sdk/src/manifest.ts`
2. Plugin config di SQLite tabel `plugins`
3. CRUD: `addPlugin()`, `removePlugin()`, `enablePlugin()`, `disablePlugin()`
4. `loadEnabledPlugins()` — connect semua enabled MCP servers saat startup
5. Register IPC handlers

**Hasil:** Plugins bisa di-manage.

---

### ISSUE-026: Plugin UI

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** UI manage plugins di sidebar.

**Langkah:**

1. Buat `src/renderer/src/components/PluginList.tsx`
2. Buat `src/renderer/src/components/PluginAddForm.tsx`
3. Toggle enable/disable, tampilkan tools per plugin

**Hasil:** User manage plugins dari UI.

---

## Phase 5 — UI Polish

### ISSUE-027: Main Layout Shell ✅ SELESAI

**Status:** ✅ Selesai

File: `src/renderer/src/App.tsx`, `components/Sidebar.tsx`, `components/ChatPanel.tsx`

Layout utama sudah diimplementasi: Left Sidebar (project selector, nav tabs, agent status, settings button) + Center Workspace (tabbed: chat, terminal, artifacts). App langsung masuk ke workspace tanpa gate API key.

**Catatan arsitektur:**

- App.tsx menggunakan state-based tab routing (bukan react-router)
- Settings diakses via SettingsModal (bukan halaman terpisah)
- Sidebar menampilkan warning jika API key belum diatur
- ChatPanel menampilkan CTA ke settings jika API key belum ada

---

### ISSUE-028: Agent Dock & Chat Panel ✅ SEBAGIAN SELESAI

**Status:** ⚙️ Sebagian selesai

File: `src/renderer/src/components/ChatPanel.tsx`

Chat panel sudah ada dengan agent selector tabs, message bubbles, dan input area. Yang belum:

- [ ] Streaming response (saat ini masih satu kali response)
- [ ] Bottom dock live status (saat ini status agent hanya di sidebar)

**Langkah lanjutan:**

1. Tambahkan `AgentDock.tsx` — bar horizontal di bawah workspace area menampilkan live status tiap agent
2. Implement streaming di ChatPanel menggunakan `window.api.agent.onStream` callback
3. Update IPC handler `agent:execute` untuk mengirim stream events

---

### ISSUE-029: Project Management UI

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** UI manage projects/workspaces.

**Langkah:**

1. Buat `src/renderer/src/components/ProjectCreateModal.tsx` — form: name + folder path (dengan folder picker)
2. Tambahkan tombol "+" di project selector di Sidebar
3. Saat create: INSERT ke SQLite + buat folder `.workspace/` dengan template files
4. Saat switch project: update stores, load related data
5. Tambahkan IPC handler `dialog:open-directory` untuk native folder picker via `dialog.showOpenDialog()`
6. Update preload dan IPC types

**Hasil:** User bisa create dan switch projects.

---

### ISSUE-031: Project Management & Persistence (Full Implementation)

**Status:** 🔲 Belum dikerjakan

**Depends on:** ISSUE-007 ✅

**Deskripsi:** Implementasi lengkap project management — create, list, switch project — dengan data tersimpan persistent ke SQLite. Saat ini data project hanya ada di Zustand store (in-memory), hilang saat app di-restart. ISSUE ini mengerjakan full data flow: IPC handlers → SQLite → Zustand store → UI.

---

#### Konteks Penting Sebelum Mulai

Baca file-file ini dulu sebelum coding:

- `src/main/db.ts` — lihat tabel `projects`: kolom `id TEXT`, `name TEXT`, `path TEXT`, `created_at`, `updated_at`
- `src/main/ipc.ts` — lihat handler `db:query` yang sudah ada (generic SQL runner). Kamu akan menambah handler spesifik di samping ini.
- `src/preload/index.ts` — lihat struktur `api` object. Kamu akan menambah group baru `project: {...}`
- `packages/shared/src/types/ipc.d.ts` — lihat interface `IpcApi`. Kamu akan extend interface ini.
- `src/renderer/src/stores/project-store.ts` — lihat `loadProjects()` yang saat ini pakai `window.api.db.query()` (raw SQL). Kamu akan ganti ini ke IPC handler khusus.
- `src/renderer/src/components/Sidebar.tsx` — lihat section "Project selector" (baris `{/* Project selector */}`). Kamu akan tambahkan tombol "+" di sini.

---

#### Langkah 1 — Tambah IPC handlers di `src/main/ipc.ts`

Buka `src/main/ipc.ts`. Di dalam fungsi `registerIpcHandlers()`, **tambahkan** handler-handler berikut tepat setelah handler `db:query` yang sudah ada:

```typescript
// ── Project handlers ─────────────────────────────────────────
ipcMain.handle('project:list', async () => {
  return db.prepare('SELECT * FROM projects ORDER BY created_at DESC').all()
})

ipcMain.handle('project:create', async (_, { id, name, path: projectPath }) => {
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)'
  ).run(id, name, projectPath)
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
})

ipcMain.handle('project:delete', async (_, id: string) => {
  db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  return { success: true }
})

ipcMain.handle('dialog:open-directory', async () => {
  const { dialog } = await import('electron')
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
    title: 'Pilih folder project'
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
})
```

**Catatan:** Import `dialog` dari `electron` sudah tersedia di main process. `ipcMain` dan `db` sudah ter-import di atas file — jangan import ulang.

---

#### Langkah 2 — Buat fungsi helper `initWorkspaceFolder` di `src/main/ipc.ts`

Tepat di atas fungsi `registerIpcHandlers()`, tambahkan helper ini:

```typescript
import { mkdirSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'

function initWorkspaceFolder(projectPath: string, projectName: string): void {
  const workspaceDir = join(projectPath, '.workspace')
  if (!existsSync(workspaceDir)) {
    mkdirSync(workspaceDir, { recursive: true })
  }

  const memoryFile = join(workspaceDir, 'memory.md')
  if (!existsSync(memoryFile)) {
    writeFileSync(
      memoryFile,
      `# ${projectName} — Workspace Memory\n\n> File ini digunakan agent untuk menyimpan context project.\n\n## Architecture\n\n(belum ada)\n\n## Conventions\n\n(belum ada)\n\n## Active Tasks\n\n(belum ada)\n`
    )
  }

  const archFile = join(workspaceDir, 'architecture.md')
  if (!existsSync(archFile)) {
    writeFileSync(
      archFile,
      `# ${projectName} — Architecture\n\n> Dokumen ini diisi oleh Planner agent.\n\n## Overview\n\n(belum ada)\n`
    )
  }
}
```

Lalu di handler `project:create`, **panggil** fungsi ini setelah INSERT ke DB:

```typescript
ipcMain.handle('project:create', async (_, { id, name, path: projectPath }) => {
  db.prepare(
    'INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)'
  ).run(id, name, projectPath)
  // Buat .workspace/ folder dan template files
  initWorkspaceFolder(projectPath, name)
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
})
```

**Catatan:** `fs` dan `path` adalah Node.js built-in, tidak perlu install. Cek dulu apakah `fs` dan `path` sudah di-import di atas `ipc.ts` — kalau belum, tambahkan import di bagian atas file.

---

#### Langkah 3 — Update `src/preload/index.ts`

Buka `src/preload/index.ts`. Di dalam object `api`, **tambahkan** group `project` dan `dialog` baru:

```typescript
project: {
  list: () => ipcRenderer.invoke('project:list'),
  create: (data: { id: string; name: string; path: string }) =>
    ipcRenderer.invoke('project:create', data),
  delete: (id: string) => ipcRenderer.invoke('project:delete', id)
},
dialog: {
  openDirectory: () => ipcRenderer.invoke('dialog:open-directory')
},
```

Tambahkan di bawah baris `models: { ... }` yang sudah ada. Jangan ubah yang sudah ada.

---

#### Langkah 4 — Update `packages/shared/src/types/ipc.d.ts`

Buka `packages/shared/src/types/ipc.d.ts`. Di dalam interface `IpcApi`, **tambahkan** dua field baru:

```typescript
project: {
  list: () => Promise<Array<{ id: string; name: string; path: string; created_at: string; updated_at: string }>>
  create: (data: { id: string; name: string; path: string }) => Promise<{ id: string; name: string; path: string; created_at: string; updated_at: string }>
  delete: (id: string) => Promise<{ success: boolean }>
}
dialog: {
  openDirectory: () => Promise<string | null>
}
```

Tambahkan setelah field `models: { ... }` yang sudah ada.

---

#### Langkah 5 — Update `src/renderer/src/stores/project-store.ts`

Buka `src/renderer/src/stores/project-store.ts`. Ganti seluruh isi file dengan versi baru ini:

```typescript
import { create } from 'zustand'

export interface Project {
  id: string
  name: string
  path: string
  created_at?: string
  updated_at?: string
}

interface ProjectState {
  projects: Project[]
  activeProject: Project | null
  isLoaded: boolean
  loadProjects: () => Promise<void>
  setActiveProject: (project: Project | null) => void
  createProject: (name: string, path: string) => Promise<Project>
  deleteProject: (id: string) => Promise<void>
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: [],
  activeProject: null,
  isLoaded: false,

  loadProjects: async () => {
    const projects = await window.api.project.list()
    const current = get().activeProject
    // Jika activeProject sudah tidak ada di list (misal dihapus), reset
    const stillExists = current ? projects.some((p) => p.id === current.id) : false
    set({
      projects,
      isLoaded: true,
      activeProject: stillExists ? current : (projects[0] ?? null)
    })
  },

  setActiveProject: (project) => set({ activeProject: project }),

  createProject: async (name: string, projectPath: string) => {
    const id = crypto.randomUUID()
    const created = await window.api.project.create({ id, name, path: projectPath })
    const projects = await window.api.project.list()
    set({ projects, activeProject: created })
    return created
  },

  deleteProject: async (id: string) => {
    await window.api.project.delete(id)
    const projects = await window.api.project.list()
    const current = get().activeProject
    set({
      projects,
      activeProject: current?.id === id ? (projects[0] ?? null) : current
    })
  }
}))
```

**Perhatian:** `loadProjects()` yang lama menggunakan `window.api.db.query()` dengan raw SQL. Kamu menggantinya dengan `window.api.project.list()` yang lebih bersih.

---

#### Langkah 6 — Buat `src/renderer/src/components/ProjectCreateModal.tsx`

Buat file baru ini. Ini adalah modal form untuk membuat project baru:

```typescript
import { useState } from 'react'
import { useProjectStore } from '../stores/project-store'

interface Props {
  isOpen: boolean
  onClose: () => void
}

export default function ProjectCreateModal({ isOpen, onClose }: Props): React.JSX.Element | null {
  const { createProject } = useProjectStore()
  const [name, setName] = useState('')
  const [folderPath, setFolderPath] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!isOpen) return null

  const handlePickFolder = async () => {
    const path = await window.api.dialog.openDirectory()
    if (path) setFolderPath(path)
  }

  const handleCreate = async () => {
    if (!name.trim()) {
      setError('Nama project tidak boleh kosong')
      return
    }
    if (!folderPath.trim()) {
      setError('Pilih folder project terlebih dahulu')
      return
    }
    setError(null)
    setIsCreating(true)
    try {
      await createProject(name.trim(), folderPath.trim())
      setName('')
      setFolderPath('')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat project')
    } finally {
      setIsCreating(false)
    }
  }

  return (
    // Overlay
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      onClick={onClose}
    >
      {/* Modal box — stop propagation agar klik dalam modal tidak tutup */}
      <div
        className="w-[420px] bg-zinc-900 border border-zinc-800 rounded-2xl p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-sm font-semibold text-zinc-200 mb-4">Buat Project Baru</h2>

        {/* Nama project */}
        <div className="mb-3">
          <label className="text-xs text-zinc-500 mb-1 block">Nama Project</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Contoh: MyBackend API"
            className="w-full px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            autoFocus
          />
        </div>

        {/* Folder path */}
        <div className="mb-4">
          <label className="text-xs text-zinc-500 mb-1 block">Folder Project</label>
          <div className="flex gap-2">
            <input
              type="text"
              value={folderPath}
              onChange={(e) => setFolderPath(e.target.value)}
              placeholder="/Users/kamu/projects/my-project"
              className="flex-1 px-3 py-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
            />
            <button
              onClick={handlePickFolder}
              className="px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-700 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors whitespace-nowrap"
            >
              Pilih Folder
            </button>
          </div>
        </div>

        {/* Error */}
        {error && (
          <p className="text-xs text-red-400 mb-3">{error}</p>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            Batal
          </button>
          <button
            onClick={handleCreate}
            disabled={isCreating}
            className="px-4 py-2 rounded-lg text-sm bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isCreating ? 'Membuat...' : 'Buat Project'}
          </button>
        </div>
      </div>
    </div>
  )
}
```

---

#### Langkah 7 — Update `src/renderer/src/components/Sidebar.tsx`

Buka `Sidebar.tsx`. Kamu perlu melakukan 3 perubahan:

**7a. Import modal** — tambahkan import di baris paling atas:

```typescript
import { useState } from 'react'
import ProjectCreateModal from './ProjectCreateModal'
```

**7b. Tambah state modal** — di dalam function `Sidebar`, tambahkan state:

```typescript
const [showCreateModal, setShowCreateModal] = useState(false)
```

**7c. Update section "Project selector"** — ganti blok `{/* Project selector */}` yang ada dengan versi ini (tambah tombol "+" dan render modal):

```tsx
{
  /* Project selector */
}
;<div className="p-3 border-b border-zinc-800">
  <div className="flex items-center justify-between mb-1.5">
    <label className="text-[10px] uppercase tracking-wider text-zinc-600 font-medium">
      Project
    </label>
    <button
      onClick={() => setShowCreateModal(true)}
      title="Buat project baru"
      className="w-4 h-4 rounded flex items-center justify-center text-zinc-600 hover:text-emerald-400 hover:bg-zinc-800 transition-colors text-xs font-bold"
    >
      +
    </button>
  </div>
  {projects.length > 0 ? (
    <select
      value={activeProject?.id || ''}
      onChange={(e) => {
        const p = projects.find((proj) => proj.id === e.target.value)
        setActiveProject(p || null)
      }}
      className="w-full px-2 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
    >
      <option value="">Pilih project...</option>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  ) : (
    <button
      onClick={() => setShowCreateModal(true)}
      className="text-xs text-zinc-600 italic hover:text-emerald-400 transition-colors"
    >
      + Buat project pertama
    </button>
  )}
</div>

{
  /* Project Create Modal */
}
;<ProjectCreateModal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} />
```

Render `<ProjectCreateModal />` bisa ditaruh di mana saja di dalam JSX return, tapi yang paling rapi adalah tepat sebelum tag penutup `</aside>`.

---

#### Verifikasi

Setelah semua langkah selesai:

1. Jalankan `bun run dev`
2. Klik tombol "+" di Sidebar — modal harus muncul
3. Isi nama project dan pilih folder — klik "Buat Project"
4. Project harus muncul di dropdown
5. Tutup app, buka lagi — project harus masih ada (tidak hilang)
6. Cek `~/.myagent/data.db` — tabel `projects` harus berisi data

**Hasil:** User bisa create project baru, data disimpan ke SQLite, folder `.workspace/` otomatis dibuat, dan data tetap ada setelah app di-restart.

---

---

### ISSUE-032: Chat Session Persistence

**Status:** 🔲 Belum dikerjakan

**Depends on:** ISSUE-007 ✅, ISSUE-031

**Deskripsi:** Saat ini semua pesan chat disimpan di `useState` di `ChatPanel.tsx` — hilang setiap kali app di-restart atau user pindah tab. ISSUE ini mengimplementasikan penyimpanan pesan ke tabel `conversations` di SQLite, dan memuatnya kembali saat user membuka project.

---

#### Konteks Penting Sebelum Mulai

Baca file-file ini dulu:

- `src/main/db.ts` — lihat tabel `conversations`: kolom `id TEXT`, `project_id TEXT`, `agent_id TEXT`, `role TEXT` (nilai: `'user'` atau `'assistant'`), `content TEXT`, `tool_calls TEXT` (JSON), `created_at DATETIME`
- `src/main/ipc.ts` — lihat handler `agent:execute` yang sudah ada. Kamu akan memodifikasi handler ini untuk menyimpan pesan setelah mendapat response.
- `src/preload/index.ts` — lihat struktur `api`. Kamu akan tambah group `conversation`.
- `packages/shared/src/types/ipc.d.ts` — kamu akan extend `IpcApi`.
- `src/renderer/src/components/ChatPanel.tsx` — lihat interface `Message` dan state `messages`. Kamu akan menambah logika load history dari SQLite.
- `src/renderer/src/stores/project-store.ts` — lihat `activeProject`. Pesan di-query berdasarkan `project_id`.

---

#### Langkah 1 — Tambah IPC handlers di `src/main/ipc.ts`

Buka `src/main/ipc.ts`. Di dalam `registerIpcHandlers()`, tambahkan handler berikut (letakkan setelah handler `project:delete` yang ditambahkan di ISSUE-031):

```typescript
// ── Conversation handlers ────────────────────────────────────
ipcMain.handle('conversation:list', async (_, { projectId, agentId, limit = 100 }) => {
  if (!projectId) return []
  if (agentId) {
    return db
      .prepare(
        'SELECT * FROM conversations WHERE project_id = ? AND agent_id = ? ORDER BY created_at ASC LIMIT ?'
      )
      .all(projectId, agentId, limit)
  }
  return db
    .prepare('SELECT * FROM conversations WHERE project_id = ? ORDER BY created_at ASC LIMIT ?')
    .all(projectId, limit)
})

ipcMain.handle('conversation:save', async (_, { id, projectId, agentId, role, content }) => {
  db.prepare(
    'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
  ).run(id, projectId, agentId, role, content)
  return { success: true }
})

ipcMain.handle('conversation:clear', async (_, { projectId, agentId }) => {
  if (!projectId) return { success: false }
  if (agentId) {
    db.prepare('DELETE FROM conversations WHERE project_id = ? AND agent_id = ?').run(
      projectId,
      agentId
    )
  } else {
    db.prepare('DELETE FROM conversations WHERE project_id = ?').run(projectId)
  }
  return { success: true }
})
```

---

#### Langkah 2 — Update handler `agent:execute` di `src/main/ipc.ts` untuk auto-save

Cari handler `agent:execute` yang sudah ada di `ipc.ts`. Saat ini handler ini hanya return response dari Gemini tanpa menyimpan apapun. Ganti seluruh handler tersebut dengan versi baru yang menyimpan kedua pesan (user dan assistant) ke SQLite:

```typescript
ipcMain.handle('agent:execute', async (_, { agentId, prompt, model, projectId, messageId }) => {
  console.log(`Executing agent ${agentId} with prompt: ${prompt}, model: ${model || 'default'}`)
  try {
    const ai = createGeminiClient()
    const selectedModel = model || 'gemini-2.5-flash'
    const result = await ai.models.generateContent({
      model: selectedModel,
      contents: prompt
    })
    const responseText = result.text || 'No response'

    // Simpan pesan user ke conversations (jika ada projectId)
    if (projectId && messageId) {
      db.prepare(
        'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
      ).run(messageId, projectId, agentId, 'user', prompt)
    }

    // Simpan pesan assistant ke conversations (jika ada projectId)
    if (projectId) {
      const assistantId = crypto.randomUUID()
      db.prepare(
        'INSERT INTO conversations (id, project_id, agent_id, role, content, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
      ).run(assistantId, projectId, agentId, 'assistant', responseText)
    }

    return { success: true, response: responseText }
  } catch (error: unknown) {
    console.error('Agent execution error:', error)
    throw error
  }
})
```

**Catatan penting:** `crypto` tersedia di Node.js 19+. Electron modern sudah support ini. Jika ada error, ganti `crypto.randomUUID()` dengan:

```typescript
import { randomUUID } from 'crypto'
// lalu pakai randomUUID()
```

---

#### Langkah 3 — Update `src/preload/index.ts`

Buka `src/preload/index.ts`. Di dalam object `api`, tambahkan group `conversation` setelah group `project` yang ditambahkan di ISSUE-031:

```typescript
conversation: {
  list: (params: { projectId: string; agentId?: string; limit?: number }) =>
    ipcRenderer.invoke('conversation:list', params),
  save: (data: { id: string; projectId: string; agentId: string; role: string; content: string }) =>
    ipcRenderer.invoke('conversation:save', data),
  clear: (params: { projectId: string; agentId?: string }) =>
    ipcRenderer.invoke('conversation:clear', params)
},
```

---

#### Langkah 4 — Update `packages/shared/src/types/ipc.d.ts`

Buka `ipc.d.ts`. Di dalam interface `IpcApi`, tambahkan field `conversation` setelah field `project`:

```typescript
conversation: {
  list: (params: { projectId: string; agentId?: string; limit?: number }) =>
    Promise<
      Array<{
        id: string
        project_id: string
        agent_id: string
        role: 'user' | 'assistant'
        content: string
        tool_calls: string | null
        created_at: string
      }>
    >
  save: (data: { id: string; projectId: string; agentId: string; role: string; content: string }) =>
    Promise<{ success: boolean }>
  clear: (params: { projectId: string; agentId?: string }) => Promise<{ success: boolean }>
}
```

---

#### Langkah 5 — Buat hook `src/renderer/src/hooks/useChatHistory.ts`

Buat file baru. Hook ini bertanggung jawab untuk load history dari SQLite dan mengkonversinya ke format `Message` yang dipakai `ChatPanel`:

```typescript
import { useCallback } from 'react'

// Tipe ini harus match dengan interface Message di ChatPanel.tsx
export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  agentName?: string
  timestamp: Date
}

export function useChatHistory() {
  const loadHistory = useCallback(
    async (projectId: string, agentId: string, agentName: string): Promise<Message[]> => {
      if (!projectId || !agentId) return []
      try {
        const rows = await window.api.conversation.list({ projectId, agentId, limit: 200 })
        return rows.map((row) => ({
          id: row.id,
          role: row.role as 'user' | 'assistant',
          content: row.content,
          agentName: row.role === 'assistant' ? agentName : undefined,
          timestamp: new Date(row.created_at)
        }))
      } catch {
        return []
      }
    },
    []
  )

  const clearHistory = useCallback(async (projectId: string, agentId?: string): Promise<void> => {
    if (!projectId) return
    await window.api.conversation.clear({ projectId, agentId })
  }, [])

  return { loadHistory, clearHistory }
}
```

---

#### Langkah 6 — Update `src/renderer/src/components/ChatPanel.tsx`

Ini adalah perubahan terbesar. Buka `ChatPanel.tsx` dan lakukan modifikasi berikut:

**6a. Tambah imports** — di bagian import atas file, tambahkan:

```typescript
import { useEffect } from 'react' // sudah ada, tidak perlu tambah
import { useProjects } from '../hooks/useStores'
import { useChatHistory } from '../hooks/useChatHistory'
```

**6b. Hapus interface `Message` lokal** karena sekarang diimport dari hook:

Ganti baris:

```typescript
interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  agentName?: string
  timestamp: Date
}
```

dengan:

```typescript
import type { Message } from '../hooks/useChatHistory'
```

**Catatan:** Jika TypeScript komplain tentang import type di tengah file, pindahkan import ini ke bagian atas bersama import lainnya.

**6c. Tambah hook dan state di dalam function `ChatPanel`** — di dalam function `ChatPanel`, setelah baris `const { agents, activeAgent } = useAgents()`, tambahkan:

```typescript
const { activeProject } = useProjects()
const { loadHistory, clearHistory } = useChatHistory()
```

**6d. Tambah `useEffect` untuk load history** — tambahkan effect ini setelah deklarasi state `messages`:

```typescript
// Load chat history dari SQLite saat project atau agent berubah
useEffect(() => {
  if (!activeProject || !activeAgent) {
    setMessages([])
    return
  }
  loadHistory(activeProject.id, activeAgent.id, activeAgent.name).then(setMessages)
}, [activeProject?.id, activeAgent?.id])
```

**6e. Update fungsi `handleSend`** — cari baris:

```typescript
const result = await window.api.agent.execute(agentId, userMsg.content, selectedModel)
```

Ganti dengan:

```typescript
const result = await window.api.agent.execute(
  agentId,
  userMsg.content,
  selectedModel,
  activeProject?.id,
  userMsg.id
)
```

Ini meneruskan `projectId` dan `messageId` ke handler `agent:execute` yang sudah kamu update di Langkah 2, sehingga pesan otomatis tersimpan di main process.

**6f. Update type signature `agent.execute`** — cek `ipc.d.ts` dan pastikan signature `execute` sudah menerima parameter opsional `projectId` dan `messageId`:

Di `packages/shared/src/types/ipc.d.ts`, cari:

```typescript
execute: (agentId: string, prompt: string, model?: string) => Promise<unknown>
```

Ganti dengan:

```typescript
execute: (
  agentId: string,
  prompt: string,
  model?: string,
  projectId?: string,
  messageId?: string
) => Promise<unknown>
```

Di `src/preload/index.ts`, cari:

```typescript
execute: (agentId, prompt, model) =>
  ipcRenderer.invoke('agent:execute', { agentId, prompt, model }),
```

Ganti dengan:

```typescript
execute: (agentId, prompt, model, projectId, messageId) =>
  ipcRenderer.invoke('agent:execute', { agentId, prompt, model, projectId, messageId }),
```

---

#### Langkah 7 — Tambah tombol "Clear History" di ChatPanel

Di `ChatPanel.tsx`, di area TopBar (section `{/* ── TopBar ─────── */}`), tambahkan tombol clear di samping tombol Download dan Maximize yang sudah ada:

```tsx
{
  /* Clear chat history */
}
{
  activeProject && messages.length > 0 && (
    <button
      title="Hapus riwayat chat"
      onClick={async () => {
        if (!activeProject || !activeAgent) return
        await clearHistory(activeProject.id, activeAgent.id)
        setMessages([])
      }}
      className="flex items-center justify-center w-7 h-7 rounded-md bg-transparent border border-zinc-800/50 text-zinc-600 hover:text-red-400 hover:bg-zinc-800 transition-colors"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polyline points="3 6 5 6 21 6" />
        <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
        <path d="M10 11v6M14 11v6" />
      </svg>
    </button>
  )
}
```

---

#### Verifikasi

Setelah semua langkah selesai:

1. Jalankan `bun run dev`
2. Pastikan ada project aktif (buat via ISSUE-031 jika belum ada)
3. Kirim beberapa pesan di chat
4. Tutup app, buka lagi — pesan harus masih muncul
5. Cek `~/.myagent/data.db` — tabel `conversations` harus berisi row dengan `project_id` yang benar
6. Ganti agent aktif (Planner/Executor/Reviewer) — history harus berubah sesuai agent
7. Tombol clear (ikon tong sampah) harus menghapus chat di UI dan di database

**Hasil:** Semua pesan chat tersimpan persistent ke SQLite. History dimuat saat buka project. History per agent terpisah. Data tidak hilang setelah app di-restart.

---

### ISSUE-030: Final Polish & Build Test

**Status:** 🔲 Belum dikerjakan

**Deskripsi:** Final testing dan build production.

**Langkah:**

1. `bun run build` — pastikan tidak error
2. Test `.app` output di Mac
3. Verifikasi semua fitur
4. Fix styling, responsive layout
5. Loading states dan error handling

**Hasil:** MVP production-ready.

---

## Dependency Graph

```
ISSUE-001 ✅ → ISSUE-002 ✅, ISSUE-003 ✅
ISSUE-003 ✅ → ISSUE-004 ✅
ISSUE-001 ✅ → ISSUE-005 ✅
ISSUE-005 ✅ → ISSUE-006 ✅, ISSUE-007 ✅
ISSUE-006 ✅ → ISSUE-008
ISSUE-008 → ISSUE-009
ISSUE-009 → ISSUE-010, ISSUE-011
ISSUE-011 → ISSUE-012, ISSUE-013, ISSUE-014
ISSUE-003 ✅ → ISSUE-015
ISSUE-015 → ISSUE-016, ISSUE-017
ISSUE-005 ✅ → ISSUE-018, ISSUE-019
ISSUE-011 → ISSUE-020, ISSUE-021, ISSUE-022
ISSUE-008 → ISSUE-023
ISSUE-023 → ISSUE-024, ISSUE-025
ISSUE-025 → ISSUE-026
ISSUE-016 + ISSUE-018 + ISSUE-019 + ISSUE-020 → ISSUE-027 ✅
ISSUE-011 → ISSUE-028 ⚙️
ISSUE-007 ✅ → ISSUE-029
ISSUE-007 ✅ → ISSUE-031
ISSUE-031 → ISSUE-032
ISSUE-027 ✅ + ISSUE-028 + ISSUE-029 + ISSUE-031 + ISSUE-032 → ISSUE-030
```

## Next Priority

> **Urutan pengerjaan yang disarankan:**
>
> 1. **ISSUE-031** — Project Management & Persistence. Tidak butuh Vercel AI SDK, bisa dikerjakan sekarang. Ini fondasi agar semua fitur lain punya konteks project.
> 2. **ISSUE-032** — Chat Session Persistence. Depends on ISSUE-031. Setelah project ada, baru percakapan bisa disimpan per project.
> 3. **ISSUE-008** — Integrasi Vercel AI SDK + Gemini. Blocker utama untuk semua fitur AI runtime (tool calling, agentic loop, streaming).
>
> ISSUE-031 dan ISSUE-032 bisa dikerjakan lebih dulu karena tidak bergantung pada Vercel AI SDK dan langsung terasa manfaatnya bagi user (data tidak hilang setelah restart).
