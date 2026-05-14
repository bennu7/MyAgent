# PRD — AI Workspace Desktop App (Gemini First)

## Product Name MyAgent

- Overmind
- RelayOS
- Foundry
- Synapse
- Nerva

> Temporary codename for this PRD: **MyAgent**

---

# 1. Product Vision

MyAgent adalah aplikasi desktop berbasis Electron yang bertindak sebagai:

> Persistent AI Engineering Workspace

Aplikasi ini memungkinkan user menjalankan beberapa AI Agent secara bersamaan dalam satu workspace engineering yang:

- persistent
- modular
- extensible
- terminal-aware
- artifact-first
- multi-agent collaborative

Fokus awal MVP:

- Gemini API KEY support
- Persistent terminal session
- Multi-agent orchestration sederhana
- Markdown & Mermaid artifact generation
- Workspace memory
- Plugin-ready architecture

---

# 2. Primary Problem

## Existing Pain Points

AI coding tools modern masih memiliki banyak keterbatasan:

### 2.1 Non-persistent terminal

Masalah:

- shell selalu baru
- login CLI ulang
- context environment hilang
- docker/service tidak persistent

Contoh:

```bash
# user sudah login sebelumnya

gcloud auth login
kubectl config use-context production
```

Namun AI agent sering tidak bisa menggunakan session yang sudah aktif.

---

### 2.2 Disposable AI Context

AI tools saat ini sering:

- lupa architecture
- lupa decision sebelumnya
- lupa convention project
- lupa progress task

User harus terus mengulang context.

---

### 2.3 Text-only Workspace

Engineering workflow sebenarnya membutuhkan:

- diagrams
- markdown
- flowchart
- terminal
- logs
- artifacts
- review diff
- architecture visualization

Namun mayoritas AI tools masih berfokus pada:

```txt
chat → response
```

---

# 3. Product Goals

## MVP Goals

### Goal 1

Persistent engineering workspace.

### Goal 2

Support multiple AI agents.

### Goal 3

Gemini-first orchestration.

### Goal 4

Persistent terminal session reuse.

### Goal 5

Artifact-first workflow.

### Goal 6

Simple plugin architecture.

---

# 4. Non Goals (MVP)

## Not Included Yet

### ❌ Full autonomous deployment

### ❌ Browser automation

### ❌ Voice assistant

### ❌ Cloud distributed agents

### ❌ Team collaboration realtime

### ❌ Marketplace ecosystem

### ❌ Mobile app

---

# 5. Target Users

## Primary Users

### Fullstack Engineers

Needs:

- persistent terminal
- architecture planning
- AI coding assistance
- markdown generation
- project memory

---

### AI-assisted Developers

Needs:

- multiple specialized agents
- cheap execution models
- premium reasoning models

---

### Technical Architects

Needs:

- diagrams
- system planning
- architecture visualization

---

# 6. Core Product Philosophy

## Philosophy 1 — Artifact First

Output utama bukan chat.

Output utama:

- markdown
- diagrams
- patches
- task plans
- architecture docs
- review results

---

## Philosophy 2 — Persistent Context

Workspace harus "ingat".

Yang diingat:

- terminal state
- architecture decisions
- coding conventions
- active tasks
- project structure

---

## Philosophy 3 — Agent Specialization

Tidak semua task harus memakai model mahal.

Contoh:

| Task                  | Model Type |
| --------------------- | ---------- |
| Architecture planning | Premium    |
| Code review           | Premium    |
| CRUD generation       | Cheap Fast |
| Markdown generation   | Cheap Fast |
| Refactor ringan       | Cheap Fast |

---

# 7. MVP Scope

## Included Features

### 7.1 Gemini API KEY Support

User dapat:

- memasukkan Gemini API KEY
- menyimpan encrypted local via Electron `safeStorage`
- memilih model Gemini
- menjalankan multiple agents

Supported model awal:

- Gemini 3.0 Flash
- Gemini 3.1 Pro

---

### 7.2 Multi Agent Workspace

Minimal 3 built-in agents:

| Agent    | Purpose        |
| -------- | -------------- |
| Planner  | task planning  |
| Executor | code execution |
| Reviewer | review & audit |

---

### 7.3 Persistent Terminal Engine

User dapat:

- membuat terminal session
- reuse terminal existing
- mempertahankan auth CLI
- menjalankan command via agent
- restore terminal state setelah app restart

---

### 7.4 Workspace Memory

Per project:

```txt
.workspace/
```

Contents:

```txt
memory.md
architecture.md
agents.json
terminal-state.json
```

---

### 7.5 Markdown Artifact Generation

AI dapat menghasilkan:

- PRD
- docs
- changelog
- onboarding docs
- technical notes

---

### 7.6 Mermaid Diagram Support

Support:

- ERD
- flowchart
- sequence diagram
- architecture diagram

Preview realtime.

---

### 7.7 Event-based Agent Communication

Agent dapat berkomunikasi via Event Bus.

Contoh:

```txt
Planner
 ↓ TASK_CREATED
Executor
 ↓ TASK_COMPLETED
Reviewer
```

---

### 7.8 Plugin-ready Architecture (MCP-first)

Support plugin system berbasis MCP (Model Context Protocol).

MyAgent bertindak sebagai **MCP Client/Host** yang bisa connect ke MCP Servers:

- Context7 — documentation lookup
- Exa — web search
- GitHub — PR integration
- Notion — workspace docs
- Custom MCP servers

Transport yang didukung:

| Transport            | Use Case                                |
| -------------------- | --------------------------------------- |
| stdio                | Local subprocess (Context7, filesystem) |
| SSE / StreamableHTTP | Remote servers                          |
| WebSocket            | Bidirectional real-time                 |

---

# 8. User Stories

## Story 1 — Persistent CLI

Sebagai engineer,
Saya ingin AI menggunakan terminal yang sudah login,
Agar saya tidak perlu auth ulang.

---

## Story 2 — Architecture Planning

Sebagai engineer,
Saya ingin planner agent membuat markdown dan diagram,
Agar saya bisa memahami project lebih cepat.

---

## Story 3 — Cheap Execution

Sebagai engineer,
Saya ingin executor memakai model murah,
Agar cost token lebih efisien.

---

## Story 4 — Agent Collaboration

Sebagai engineer,
Saya ingin planner dan executor saling berkomunikasi,
Agar workflow otomatis lebih efektif.

---

# 9. System Architecture

## High Level Architecture

```txt
Electron Desktop App
        ↓
┌─── Renderer Process (React) ───┐
│  UI Components                  │
│  Zustand Store                  │
│  xterm.js (terminal UI)        │
│  Mermaid Preview                │
│  Monaco Editor                  │
└──────────┬──────────────────────┘
           │ IPC Bridge (Preload Script)
┌──────────┴──────────────────────┐
│  Main Process                    │
│  ├── AI Runtime Kernel           │
│  ├── Agent Registry              │
│  ├── Event Bus                   │
│  ├── Model Router                │
│  ├── Tool System                 │
│  ├── Plugin Runtime (MCP Client) │
│  ├── Workspace Memory            │
│  ├── Artifact Engine             │
│  ├── Permission / Safety Layer   │
│  └── Database (better-sqlite3)   │
└──────────┬──────────────────────┘
           │ Unix Socket / JSON-RPC
┌──────────┴──────────────────────┐
│  Terminal Daemon                 │
│  (ELECTRON_RUN_AS_NODE=1)       │
│  ├── PTY Manager (node-pty)     │
│  ├── Headless xterm.js          │
│  └── Session State Store        │
└─────────────────────────────────┘
```

---

## 9.1 Process Separation

| Engine                        | Process         | Alasan                     |
| ----------------------------- | --------------- | -------------------------- |
| UI (React, xterm.js, Mermaid) | Renderer        | DOM rendering              |
| State (Zustand)               | Renderer        | UI reactivity              |
| Terminal Engine (node-pty)    | Terminal Daemon | Persist across app restart |
| Database (better-sqlite3)     | Main            | Sync C++ binding           |
| AI Runtime (Gemini API)       | Main            | API key security           |
| Event Bus                     | Main            | Central orchestrator       |
| MCP Client                    | Main            | Plugin management          |

---

## 9.2 IPC Architecture

Electron security best practices:

- `nodeIntegration: false`
- `contextIsolation: true`
- `sandbox: true`

Semua komunikasi Renderer ↔ Main melalui Preload Script:

```typescript
// src/preload/index.ts
contextBridge.exposeInMainWorld('api', {
  terminal: {
    spawn: (opts) => ipcRenderer.invoke('terminal:spawn', opts),
    write: (id, data) => ipcRenderer.send('terminal:write', { id, data }),
    onData: (cb) => ipcRenderer.on('terminal:data', cb),
    resize: (id, cols, rows) => ipcRenderer.send('terminal:resize', { id, cols, rows }),
    list: () => ipcRenderer.invoke('terminal:list')
  },
  agent: {
    execute: (agentId, prompt) => ipcRenderer.invoke('agent:execute', { agentId, prompt }),
    onStream: (cb) => ipcRenderer.on('agent:stream', cb),
    stop: (agentId) => ipcRenderer.invoke('agent:stop', agentId)
  },
  db: {
    query: (sql, params) => ipcRenderer.invoke('db:query', { sql, params })
  },
  settings: {
    getApiKey: () => ipcRenderer.invoke('settings:get-api-key'),
    setApiKey: (key) => ipcRenderer.invoke('settings:set-api-key', key)
  }
})
```

---

# 10. Technical Stack

## Runtime & Tooling

| Technology    | Purpose                         |
| ------------- | ------------------------------- |
| Bun           | package manager & script runner |
| TypeScript    | type safety                     |
| electron-vite | bundler & dev server            |

---

## Desktop Layer

| Technology     | Purpose          |
| -------------- | ---------------- |
| Electron       | desktop runtime  |
| React TSX      | frontend         |
| Tailwind       | styling          |
| Zustand        | state management |
| Tanstack Query | async state      |
| Framer Motion  | animations       |

---

## Terminal Layer

| Technology             | Purpose                          |
| ---------------------- | -------------------------------- |
| xterm.js               | terminal UI (renderer)           |
| @xterm/headless        | headless terminal state (daemon) |
| @xterm/addon-fit       | auto resize                      |
| @xterm/addon-serialize | state serialization              |
| node-pty               | persistent shell (daemon)        |

---

## AI Layer

| Technology           | Purpose                           |
| -------------------- | --------------------------------- |
| Vercel AI SDK (`ai`) | provider-agnostic agent framework |
| @ai-sdk/google       | Gemini provider                   |
| zod                  | tool input schema validation      |

> Vercel AI SDK dipilih karena: provider-agnostic (mempermudah V2 multi-provider), built-in multi-step tool calling, streaming, dan sudah ada MCP integration.

---

## Plugin Layer

| Technology                | Purpose        |
| ------------------------- | -------------- |
| @modelcontextprotocol/sdk | MCP client SDK |

---

## Storage Layer

| Technology     | Purpose        |
| -------------- | -------------- |
| SQLite         | local database |
| better-sqlite3 | SQLite driver  |

---

## Visualization Layer

| Technology | Purpose             |
| ---------- | ------------------- |
| Mermaid    | diagrams            |
| React Flow | graph visualization |

---

# 11. Agent Architecture

## Agent Structure

Each agent memiliki:

```json
{
  "id": "planner-agent",
  "name": "Planner",
  "model": "gemini-3.1-pro",
  "role": "planner",
  "systemPrompt": "You are a senior architect...",
  "tools": ["readFile", "writeFile", "readMemory", "writeMemory", "createDiagram"],
  "permissions": {
    "terminal": false,
    "write": true,
    "delete": false
  },
  "safetyMode": "approval"
}
```

---

## 11.1 Agentic Loop (ReAct Pattern)

Setiap agent menjalankan loop:

```txt
1. Terima prompt + system instruction + workspace memory
2. Kirim ke LLM dengan tool definitions
3. LLM merespons dengan text ATAU tool call
4. Jika tool call → cek permission → eksekusi tool → kirim hasil kembali ke LLM
5. Ulangi step 3-4 sampai LLM selesai (stop condition)
6. Return final response + artifacts
```

Implementasi menggunakan Vercel AI SDK:

```typescript
import { generateText, tool, isStepCount } from 'ai'
import { google } from '@ai-sdk/google'

const result = await generateText({
  model: google('gemini-3-flash-preview'),
  system: buildSystemPrompt(agentConfig, workspaceMemory),
  prompt: userPrompt,
  tools: agentTools,
  stopWhen: isStepCount(10)
})
```

---

## 11.2 Tool System

Setiap tool didefinisikan dengan:

```typescript
const readFile = tool({
  description: 'Baca file dari workspace',
  inputSchema: z.object({ path: z.string() }),
  execute: async ({ path }) => fs.readFile(path, 'utf-8')
})
```

Built-in tools:

| Tool           | Agent Access      | Description                  |
| -------------- | ----------------- | ---------------------------- |
| readFile       | All               | Baca file dari workspace     |
| writeFile      | Executor, Planner | Tulis/edit file              |
| executeCommand | Executor          | Jalankan command di terminal |
| readMemory     | All               | Baca workspace memory        |
| writeMemory    | Planner           | Update workspace memory      |
| createDiagram  | Planner           | Generate mermaid diagram     |
| searchCode     | All               | Cari pattern di codebase     |

---

## 11.3 Agent Memory & Context Management

System prompt builder:

```txt
1. Baca .workspace/memory.md → inject sebagai context
2. Baca .workspace/architecture.md → inject sebagai reference
3. Baca agent config → inject role & permissions
4. Baca conversation history dari SQLite → inject recent messages
5. Gabungkan semua → kirim sebagai system instruction
```

---

# 12. Model Routing Strategy

## Planner Agent

Purpose:

- reasoning
- planning
- architecture

Recommended:

- Gemini 3.1 Pro

---

## Executor Agent

Purpose:

- code edits
- markdown generation
- repetitive tasks

Recommended:

- Gemini 3.0 Flash

---

## Reviewer Agent

Purpose:

- auditing
- validation
- review

Recommended:

- Gemini 3.1 Pro

---

# 13. Event Bus Architecture

## Event-driven Communication

Avoid direct agent coupling.

Use:

```txt
EVENT BUS
```

Example:

```txt
Planner Agent
    ↓ emit
TASK_CREATED

Executor Agent
    ↓ emit
TASK_COMPLETED

Reviewer Agent
    ↓ emit
REVIEW_FINISHED
```

Event types:

```typescript
type EventMap = {
  'task:created': { taskId: string; description: string; assignee: string }
  'task:completed': { taskId: string; result: string; artifacts: string[] }
  'review:requested': { taskId: string; files: string[] }
  'review:finished': { taskId: string; approved: boolean; comments: string }
  'agent:started': { agentId: string }
  'agent:stopped': { agentId: string }
  'terminal:output': { sessionId: string; data: string }
}
```

---

# 14. Folder Structure (Proposed)

```txt
/apps
  /desktop
    /src
      /main           ← Electron Main Process
        index.ts
        ipc.ts         ← IPC handler registry
        db.ts          ← SQLite setup
        safe-storage.ts ← API key encryption
      /preload         ← Preload bridge
        index.ts
      /renderer        ← React app
        /src
          /components
          /stores      ← Zustand
          /hooks
          /pages
    /resources         ← icons, assets

/packages
  /ui                  ← shared UI components
  /shared              ← shared types & utils
  /agents              ← agent runtime, tool system, model router
  /event-bus           ← typed event emitter
  /plugin-sdk          ← MCP client wrapper
  /artifact-engine     ← markdown, mermaid generation
  /terminal-engine     ← PTY manager, daemon, session state

/workspace             ← default workspace template
  .workspace/
    memory.md
    architecture.md
    agents.json
    terminal-state.json
```

---

# 15. Proposed UI Layout

## Main Layout

```txt
┌─────────────────────────────────────┐
│ Top Navigation                      │
├────────────┬────────────────────────┤
│            │                        │
│ Sidebar    │ Workspace Area         │
│            │                        │
│ - Project  │ - Markdown             │
│ - Agents   │ - Mermaid              │
│ - Files    │ - Terminal             │
│ - Plugins  │ - Artifacts            │
│            │                        │
├────────────┴────────────────────────┤
│ Agent Dock                          │
│ [Planner] [Executor] [Reviewer]     │
└─────────────────────────────────────┘
```

---

# 16. UX Design Direction

## Design Principles

### Principle 1

Workspace terasa seperti cockpit engineering.

### Principle 2

Minimize chat-centric interaction.

### Principle 3

Artifact harus lebih dominan daripada conversation.

### Principle 4

Terminal harus menjadi first-class citizen.

---

## Visual Style

### Theme

Dark futuristic workspace.

Inspirasi:

- Linear
- Cursor
- Raycast
- Vercel
- Obsidian

---

## UI Components

### Left Sidebar

Contains:

- projects
- files
- agents
- plugin list

---

### Center Workspace

Dynamic tabs:

- markdown
- mermaid
- terminal
- diff
- logs

---

### Right Panel

Agent conversations:

- planner thoughts
- executor logs
- reviewer outputs

---

### Bottom Dock

Live agent status:

```txt
[Planner] Thinking...
[Executor] Editing auth.ts
[Reviewer] Reviewing patch
```

---

# 17. Plugin Architecture (MCP-first)

## Goal

Allow extensibility via MCP (Model Context Protocol).

---

## MyAgent sebagai MCP Host

MyAgent menjalankan MCP Client yang connect ke MCP Servers:

```typescript
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const transport = new StdioClientTransport({
  command: 'npx',
  args: ['-y', '@context7/mcp-server']
})
const client = new Client({ name: 'myagent', version: '1.0.0' })
await client.connect(transport)
const { tools } = await client.listTools()
```

---

## MCP Tool → AI SDK Tool Bridge

```typescript
function mcpToolToAITool(mcpTool, mcpClient) {
  return tool({
    description: mcpTool.description,
    inputSchema: zodFromJsonSchema(mcpTool.inputSchema),
    execute: async (args) => {
      const result = await mcpClient.callTool({
        name: mcpTool.name,
        arguments: args
      })
      return result.content.map((c) => c.text).join('\n')
    }
  })
}
```

---

## Plugin Manifest

```json
{
  "name": "context7",
  "type": "mcp",
  "transport": "stdio",
  "command": "npx",
  "args": ["-y", "@context7/mcp-server"],
  "enabled": true
}
```

---

## Future Plugin Types

| Plugin   | Purpose        |
| -------- | -------------- |
| Exa      | web search     |
| Context7 | documentation  |
| Notion   | workspace docs |
| GitHub   | PR integration |
| Slack    | notifications  |

---

# 18. Terminal Engine Design

## Key Feature

Persistent shell reuse — survive app restart.

---

## Architecture: Terminal Daemon

```txt
Electron Main Process
        ↓ spawn (ELECTRON_RUN_AS_NODE=1)
Terminal Daemon (separate Node.js process)
        ↓ manages
PTY Sessions (node-pty)
        ↑ communicates via
Unix Domain Socket (JSON-RPC)
```

Daemon berjalan independen dari Electron app. Jika app restart atau crash, daemon tetap hidup dan session terminal tetap aktif.

---

## Session Lifecycle

```txt
CREATE → session spawned, PTY aktif
ATTACH → client reconnect ke session
DETACH → client disconnect, session tetap hidup
RESTORE → cold restore dari disk jika daemon crash
DESTROY → session di-kill manual
```

---

## Session State Serialization

```json
{
  "id": "term-1",
  "shell": "/bin/zsh",
  "cwd": "/Users/user/project",
  "env": { "KUBECONFIG": "..." },
  "scrollback": "serialized via @xterm/addon-serialize",
  "startedAt": "2026-05-12T10:00:00Z",
  "endedAt": null
}
```

---

## Example Sessions

```txt
Terminal #1
- gcloud auth active
- kubectl prod

Terminal #2
- bun dev

Terminal #3
- docker compose
```

---

# 19. Security Considerations

## 19.1 Permission System

Each agent memiliki permission.

Example:

| Permission    | Planner | Executor | Reviewer |
| ------------- | ------- | -------- | -------- |
| Read Files    | Yes     | Yes      | Yes      |
| Write Files   | Yes     | Yes      | No       |
| Execute Shell | No      | Yes      | No       |
| Delete Files  | No      | Limited  | No       |

---

## 19.2 Safety Mode (3-tier)

| Mode         | Behavior                          |
| ------------ | --------------------------------- |
| Safe         | Block destructive operations      |
| Approval     | UI popup confirm sebelum eksekusi |
| Unrestricted | Langsung eksekusi (power users)   |

---

## 19.3 API Key Security

Gunakan Electron `safeStorage` API (OS keychain):

```typescript
import { safeStorage } from 'electron'
// Encrypt
const encrypted = safeStorage.encryptString(apiKey)
// Decrypt
const apiKey = safeStorage.decryptString(buffer)
```

Never:

- upload automatically
- expose plaintext
- store in plain JSON

---

## 19.4 Electron Hardening

- `nodeIntegration: false`
- `contextIsolation: true`
- `sandbox: true`
- Content Security Policy (CSP)
- `@electron/fuses` untuk production

---

# 20. Database Schema (Simplified)

## Tables

### projects

```txt
id
name
path
created_at
updated_at
```

---

### agents

```txt
id
name
model
role
system_prompt
tools (JSON)
permissions (JSON)
safety_mode
config (JSON)
```

---

### terminal_sessions

```txt
id
project_id
shell
cwd
status (active/detached/ended)
started_at
ended_at
```

---

### artifacts

```txt
id
project_id
type (markdown/mermaid/patch/plan)
title
path
created_by_agent
created_at
```

---

### conversations

```txt
id
project_id
agent_id
role (user/assistant/tool)
content
tool_calls (JSON)
created_at
```

---

### plugins

```txt
id
name
type (mcp)
transport (stdio/sse/ws)
config (JSON)
enabled
```

---

### workspace_memory

```txt
id
project_id
key
value
updated_at
```

---

# 21. MVP Execution Plan

## Phase 1 — Foundation (1-2 minggu)

Tasks:

- Electron + electron-vite scaffold (Bun)
- Native module pipeline (better-sqlite3, node-pty)
- IPC Bridge architecture (typed preload)
- SQLite setup (WAL mode, migrations)
- Zustand store (synced via IPC)
- Tailwind + dark theme design system
- API Key management (safeStorage)

---

## Phase 2 — AI Runtime (1-2 minggu)

Tasks:

- Vercel AI SDK + @ai-sdk/google integration
- Agent registry (CRUD, config)
- Tool system (definition, registration)
- Agentic loop (ReAct, multi-step, streaming)
- Model router (route by agent role)
- System prompt builder (inject memory)
- Event bus (typed emitter)

---

## Phase 3 — Workspace (2 minggu)

Tasks:

- Terminal daemon (PTY manager, Unix socket)
- Terminal UI (xterm.js + IPC bridge)
- Terminal persistence (state serialization, restore)
- Markdown editor workspace
- Mermaid preview realtime
- Artifact system (CRUD, organize)
- Agent ↔ Terminal integration
- Safety/Approval system (3-tier)

---

## Phase 4 — Plugin & MCP (1 minggu)

Tasks:

- MCP Client SDK integration
- Plugin manifest system
- MCP ↔ AI Tool bridge (adapter)
- Built-in plugins (Context7, Exa)
- Plugin UI (list, enable/disable, config)

---

# 22. Future Roadmap

## V2

- OpenRouter support
- Claude support
- GPT support
- Ollama support
- advanced memory (vector search)
- git awareness
- Terminal daemon full cold restore

---

## V3

- agent marketplace
- collaborative team mode
- cloud sync
- infra monitoring
- workflow automation

---

# 23. Success Metrics

## Technical Metrics

| Metric           | Target  |
| ---------------- | ------- |
| App startup      | < 5 sec |
| Terminal restore | < 2 sec |
| Agent response   | < 5 sec |

---

## Product Metrics

| Metric                   | Goal       |
| ------------------------ | ---------- |
| Daily active workspace   | increasing |
| Reused terminal sessions | high       |
| Generated artifacts      | high       |

---

# 24. Risks

## Risk 1

Electron memory usage.

Mitigation:

- lazy loading
- virtualization

---

## Risk 2

Complex agent orchestration.

Mitigation:

- start event-driven simple
- avoid autonomous loops initially

---

## Risk 3

Gemini API instability.

Mitigation:

- abstraction provider layer (Vercel AI SDK)
- fallback architecture

---

## Risk 4

Native module build failures.

Mitigation:

- electron-rebuild
- asarUnpack configuration
- CI/CD build matrix testing

---

# 25. Final MVP Summary

MVP focus:

> Build a persistent multi-agent engineering workspace powered by Gemini.

Core value:

- persistent context
- reusable terminal
- artifact-first workflow
- collaborative agents
- markdown + diagram native workflow

The product should feel less like:

```txt
AI chatbot
```

and more like:

```txt
Operating system for AI-assisted engineering.
```
