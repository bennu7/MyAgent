# AGENTS.md — Panduan Pengembangan MyAgent

> **How to develop** — pola kode, commit, debugging, dan provider-specific notes.
> **What to build** — lihat [`PRD.md`](./PRD.md). **Task tracking** — `ISSUES.md` (local).

---

## ⚠️ PENGINGAT KRITIS

### File yang TIDAK Boleh Di-Push

File-file berikut adalah **LOCAL ONLY** dan **TIDAK BOLEH** di-commit ke git:

- `.kiro/settings/mcp.json` — MCP server configuration dengan API credentials

File-file ini sudah ada di `.gitignore` dan akan diabaikan oleh git. Jika tidak sengaja di-commit, akan dihapus di commit cleanup berikutnya.

### File yang HARUS Di-Push

- `AGENTS.md` — **HARUS** di-push ke repository sebagai dokumentasi team development
- `PRD.md` — **HARUS** di-push ke repository sebagai product requirements document
- `ISSUES.md` — **HARUS** di-push ke repository sebagai development tracking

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
chore: remove MCP config from version control

Remove sensitive and local-only files from git tracking:
- .kiro/settings/mcp.json: MCP server configuration with credentials

This file is now ignored by .gitignore and will not be tracked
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
│   │   ├── providers/      ← ProviderGateway (Gemini, OpenRouter, AgentRouter, …)
│   │   │   ├── agentrouter-provider.ts
│   │   │   └── agentrouter-sanitize.ts ← WAF bypass untuk AgentRouter API
│   │   └── tools/          ← Tool registry (filesystem, git, terminal)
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
├── PRD.md                 ← Product spec & roadmap (single source of truth)
├── ISSUES.md              ← Local task tracking (jangan di-push)
└── AGENTS.md              ← Development guide (this file)
```

### Import Path Aliases

Path alias dikonfigurasi di `tsconfig.web.json` (renderer). **Tidak ada alias untuk main process atau preload.**

| Alias         | Resolves to            | Tersedia di                           |
| ------------- | ---------------------- | ------------------------------------- |
| `@renderer/*` | `./src/renderer/src/*` | Renderer only (`src/renderer/src/**`) |

Aturan:

- **Renderer** (`src/renderer/src/`): gunakan `@renderer/` untuk import antar module dalam renderer.
- **Main process** (`src/main/`) dan **preload** (`src/preload/`): tidak ada path alias — gunakan relative import.
- **Shared types** (`packages/shared/src/`): diakses dari renderer via relative path, bukan alias.

```typescript
// ✅ BENAR — di dalam renderer
import { Message } from '@renderer/types/chat'
import { useProjectStore } from '@renderer/stores/project-store'
import { Button } from '@renderer/components/ui/button'

// ❌ SALAH — @renderer tidak tersedia di main process atau preload
import { something } from '@renderer/...'

// ✅ BENAR — main process, gunakan relative import
import { something } from '../other-module'
```

---

## 📊 Status & Roadmap

**Spesifikasi produk, fase pengembangan, prioritas fitur, dan status implementasi** ada di [`PRD.md`](./PRD.md).

**Task breakdown per issue** ada di `ISSUES.md` (local only, lihat [PENGINGAT KRITIS](#-pengingat-kritis)).

Jangan duplikasi status fase di file ini — update `PRD.md` / `ISSUES.md` saat progress berubah.

---

## 🔧 Detail Implementasi Kunci

### Source Code Documentation & Function Signature Rules

Gunakan dokumentasi source code secara selektif untuk bagian yang krusial. Tujuannya bukan membuat komentar sebanyak mungkin, tetapi memastikan developer berikutnya memahami **intent**, **kontrak input/output**, dan **edge case** pada kode penting.

#### Kapan wajib menambahkan dokumentasi

Tambahkan dokumentasi berbahasa Inggris untuk function/class/module yang:

- Menangani logic krusial: agent runtime, tool execution, approval flow, token budgeting, prompt building, provider gateway, sanitasi AgentRouter, database migration, safe storage, filesystem security, terminal safety.
- Memiliki side effect penting: menulis database, menulis file, menjalankan terminal command, mengirim IPC event, memanggil API eksternal, atau mengubah state global.
- Memiliki aturan keamanan, fallback, retry, quota, rate limit, atau behavior provider-specific.
- Dipakai lintas module atau menjadi public API internal.
- Tidak langsung jelas dari nama function dan tipe parameternya.

Tidak perlu dokumentasi panjang untuk component UI kecil, helper trivial, atau wrapper yang sudah jelas dari namanya.

#### Bahasa dokumentasi

- Semua komentar source code dan JSDoc baru harus menggunakan **Bahasa Inggris profesional**.
- Penjelasan boleh singkat, tetapi harus menjawab “why/contract”, bukan mengulang “what” yang sudah jelas dari kode.
- Hindari komentar yang hanya menerjemahkan kode.

```ts
// ❌ Bad — repeats the code
// Increment count by one
count += 1

// ✅ Good — explains intent/constraint
// Keep one slot reserved for the final synthesis response.
const usableBudget = contextLimit - OUTPUT_TOKEN_RESERVE
```

#### Format JSDoc untuk function krusial

Gunakan JSDoc untuk function krusial, terutama jika memiliki parameter object, optional fields, return contract, atau error/fallback behavior.

```ts
interface ResolveSearchReadQuotaInput {
  prompt: string
  maxSteps: number
  model?: string
  contextLimit?: number
}

interface ResolveSearchReadQuotaResult {
  taskType: TaskType
  quota: number
  hardCap: number
  reason: string
}

/**
 * Resolves the per-turn search/read budget for an agent run.
 *
 * The quota is intentionally adaptive: simple prompts stay cheap, while
 * codebase analysis and large refactors get enough room to inspect multiple
 * files without disabling loop protection.
 */
export function resolveSearchReadQuota({
  prompt,
  maxSteps,
  model,
  contextLimit
}: ResolveSearchReadQuotaInput): ResolveSearchReadQuotaResult {
  // ...
}
```

#### Parameter object rule

Jika function menerima **lebih dari 2 parameter**, gunakan **single object parameter**. Ini wajib terutama jika ada parameter opsional, boolean flag, atau beberapa parameter dengan tipe sama.

```ts
// ❌ Avoid — hard to read, easy to swap, optional args become confusing
function saveMessage(
  sessionId: string,
  projectId: string,
  agentId: string,
  role: string,
  content: string,
  inputTokens?: number,
  outputTokens?: number,
  isSummary?: boolean
) {}

// ✅ Prefer — self-documenting and safer for optional fields
interface SaveMessageInput {
  sessionId: string
  projectId: string
  agentId: string
  role: 'user' | 'assistant' | 'tool'
  content: string
  inputTokens?: number
  outputTokens?: number
  isSummary?: boolean
}

function saveMessage({
  sessionId,
  projectId,
  agentId,
  role,
  content,
  inputTokens,
  outputTokens,
  isSummary = false
}: SaveMessageInput) {}
```

#### Boolean and optional parameter rules

- Hindari boolean positional seperti `saveMessage(..., true, false)` karena sulit dibaca.
- Gunakan named option object seperti `{ isSummary: true, shouldArchive: false }`.
- Optional parameter sebaiknya berada dalam object parameter, bukan berderet di akhir signature.
- Jika function sudah existing dan dipakai banyak tempat, refactor signature secara bertahap dan jangan ubah behavior dalam commit yang sama kecuali diperlukan.

#### Type and naming conventions

- Buat `Input`, `Options`, atau `Result` type/interface untuk function krusial.
  - `CreateProjectInput`
  - `ResolveSearchReadQuotaInput`
  - `AgentRuntimeRunOptions`
  - `ToolExecutionResult`
- Gunakan nama field yang menjelaskan domain, bukan singkatan ambigu.
- Return object lebih disukai untuk hasil multi-field agar mudah ditambah tanpa breaking call sites.
- Untuk public internal helper, export type bersama function agar test dan caller bisa memakai kontrak yang sama.

#### Error handling documentation

Jika function bisa throw, mengembalikan fallback, atau sengaja menelan error, dokumentasikan kontraknya.

```ts
/**
 * Loads persisted conversation history for the given session.
 *
 * Returns an empty array when the session has no messages. Database errors are
 * not swallowed because callers need to surface load failures to the renderer.
 */
function loadHistory({ sessionId, limit = 100 }: LoadHistoryInput): ConversationRow[] {
  // ...
}
```

#### Refactor policy untuk signature lama

- Jangan refactor semua function lama hanya demi style jika tidak terkait task.
- Saat menyentuh function lama yang punya lebih dari 2 parameter, pertimbangkan migrasi ke object parameter jika risiko rendah.
- Untuk function dengan banyak call site, buat wrapper kompatibilitas sementara atau lakukan refactor dalam commit khusus.
- Update tests/call sites bersamaan dengan perubahan signature.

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

Saat menambah tool baru, daftarkan via `toolRegistry` di modul tool terkait (contoh: `src/main/tools/filesystem-tools.ts`):

```typescript
// 1. Deklarasi ToolDefinition
const MY_TOOL: ToolDefinition = {
  name: 'toolName',
  description: 'Clear description of what tool does',
  parameters: {
    type: 'object',
    properties: {
      param1: { type: 'string', description: 'Parameter description' }
    },
    required: ['param1']
  }
}

// 2. Handler + register
toolRegistry.register(MY_TOOL, async (args) => {
  const param1 = String(args.param1 ?? '')
  if (!param1) return { error: 'Parameter "param1" is required' }
  return { success: true, result: await doSomething(param1) }
})

// 3. Register in ipc.ts initialization
import { registerMyTools } from './tools/my-tools'
registerMyTools() // Add to tools initialization section
```

#### Available Tools

**Filesystem Tools** (`readFile`, `listFiles`, `searchCode`)

- Read files, explore project structure, search code patterns

**Git Tools** (`gitStatus`, `gitLog`, `gitDiff`, `gitBranch`, `gitRemote`)

- Query repository state, view commit history, check differences

**Terminal Tools** (`terminalExec`, `terminalListSessions`, `terminalSendInput`, etc.)

- Execute terminal commands, manage PTY sessions, capture output

**Search & Web Tools** (via MCP — NO API KEY REQUIRED)

- `web_search_exa`: Search the web for current information, news, facts, articles
  - Returns clean, ready-to-use content from top results
  - Natural language queries (e.g., "blog post comparing React and Vue performance")
  - Optional categories: `category:people`, `category:company` for LinkedIn profiles/companies
- `web_fetch_exa`: Extract full content from specific URLs as clean markdown
  - Perfect for reading full documentation pages, blog posts, API references
  - Batch multiple URLs in one call
  - Configurable max characters per page

**Note:** Search tools are MCP-based and don't require any API keys. They're automatically available through the Exa MCP server integration.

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

### UI & Component Best Practices — shadcn/ui + Semantic Design Tokens

#### Filosofi shadcn/ui

shadcn/ui adalah **open-code component library** (bukan npm package). Setiap component adalah code yang Anda kerjakan, bukan black box. Principles:

- **Open Code**: Full transparency, modifiable, AI-friendly
- **Composition**: Consistent, composable interface
- **Beautiful Defaults**: Carefully chosen defaults yang already look good
- **Semantic Design**: Components align dengan design tokens, bukan hardcoded colors

Referensi: [https://ui.shadcn.com/docs](https://ui.shadcn.com/docs)

#### shadcn/ui Component Usage

##### Button Component

```tsx
// ✅ Prefer shadcn Button
import { Button } from "@/components/ui/button"

// Variants
<Button variant="default">Default</Button>
<Button variant="outline">Outline</Button>
<Button variant="secondary">Secondary</Button>
<Button variant="ghost">Ghost</Button>
<Button variant="destructive">Delete</Button>
<Button variant="link">Link</Button>

// Sizes
<Button size="default">Default</Button>
<Button size="sm">Small</Button>
<Button size="lg">Large</Button>
<Button size="icon">Icon Only</Button>
<Button size="icon-sm"><IconName /></Button>

// Loading state
<Button disabled>
  <Spinner data-icon="inline-start" />
  Loading
</Button>

// Icon + text
import { PlusIcon } from "lucide-react"
<Button variant="outline" size="sm">
  <PlusIcon data-icon="inline-start" />
  New Project
</Button>
```

##### Form Components (Input, Textarea, Select)

```tsx
// ✅ Gunakan shadcn form jika available
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"

<div className="flex flex-col gap-2">
  <label className="text-sm font-medium text-foreground">Project Name</label>
  <Input
    placeholder="My Project"
    className="bg-muted border-border text-foreground"
  />
  <p className="text-xs text-muted-foreground">Give your project a name</p>
</div>

// Textarea dengan keyboard support
<textarea
  onKeyDown={(e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }}
  className="w-full px-3 py-2 bg-background border border-border rounded-lg text-foreground"
/>
```

##### Popover & Dropdown

```tsx
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
;<DropdownMenu>
  <DropdownMenuTrigger asChild>
    <Button variant="outline" size="icon">
      ⋮
    </Button>
  </DropdownMenuTrigger>
  <DropdownMenuContent align="end" className="w-40">
    <DropdownMenuItem>Edit</DropdownMenuItem>
    <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
```

##### Accordion (Expandable content)

```tsx
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent
} from '@/components/ui/accordion'
;<Accordion type="single" collapsible>
  <AccordionItem value="item-1">
    <AccordionTrigger>Is this collapsed by default?</AccordionTrigger>
    <AccordionContent>Yes, use `defaultValue={undefined}` to collapse all</AccordionContent>
  </AccordionItem>
</Accordion>
```

#### Component Composition Patterns

##### Cards & Containers

```tsx
// ✅ BENAR — semantic tokens + consistent spacing
<div className="bg-panel rounded-lg border border-border p-4">
  <h3 className="text-sm font-semibold text-foreground mb-2">Title</h3>
  <p className="text-xs text-muted-foreground">Description</p>
</div>

// ❌ SALAH — inline hardcoded colors
<div className="bg-gray-800 text-gray-200 p-4">Content</div>
```

##### Message Bubbles (Chat)

```tsx
// User message (right-aligned)
<div className="flex justify-end">
  <div className="max-w-[80%] px-4 py-3 rounded-2xl rounded-br-md bg-accent/20 text-accent-foreground border border-accent/20">
    <p className="whitespace-pre-wrap">{msg.content}</p>
    <div className="flex items-center justify-between gap-2 mt-2 text-xs text-muted-foreground">
      <span>{formatTime(msg.timestamp)}</span>
    </div>
  </div>
</div>

// Assistant message (left-aligned)
<div className="flex justify-start">
  <div className="max-w-[80%] px-4 py-3 rounded-2xl rounded-bl-md bg-muted/80 border border-border/50">
    <div className="prose prose-sm text-muted-foreground">
      <MarkdownResponse content={msg.content} />
    </div>
    <div className="flex items-center justify-between gap-2 mt-2 text-xs text-muted-foreground">
      <span>{formatTime(msg.timestamp)}</span>
    </div>
  </div>
</div>
```

##### Action Buttons (Hover state)

```tsx
// ✅ Group-based hover reveal (chat actions)
<div className="group flex items-start gap-2">
  <div className="flex-1">Bubble content</div>
  <div className="flex items-center gap-1">
    <button className="p-1.5 rounded-lg border border-border text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground hover:bg-muted transition-all">
      <CopyIcon className="w-3.5 h-3.5" />
    </button>
    <button className="p-1.5 rounded-lg border border-border text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground hover:bg-muted transition-all">
      <EditIcon className="w-3.5 h-3.5" />
    </button>
  </div>
</div>
```

#### Icons & lucide-react

```tsx
import { Copy, Check, Edit, Trash2, ChevronDown, Plus } from "lucide-react"

// ✅ Icons dari lucide-react dengan semantic colors
<Copy className="w-3.5 h-3.5 text-muted-foreground" />
<Check className="w-3.5 h-3.5 text-green-500" />
<Trash2 className="w-3.5 h-3.5 text-destructive" />

// Dengan hover effect
<button className="hover:text-foreground">
  <Edit className="w-4 h-4" />
</button>
```

#### Spacing & Layout Consistency

```tsx
// ✅ Consistent spacing scale
<div className="flex flex-col gap-2">
  <div className="text-sm font-semibold">Label</div>
  <div className="flex gap-2">
    <Button size="sm">Action 1</Button>
    <Button size="sm" variant="outline">
      Action 2
    </Button>
  </div>
</div>

// Gap scale: gap-1 (0.25rem), gap-2 (0.5rem), gap-3 (0.75rem), gap-4 (1rem), gap-6 (1.5rem)
```

#### Accessibility

```tsx
// ✅ Always include aria labels
<button
  onClick={handleCopy}
  aria-label="Copy message"
  title="Copy message"
  className="..."
>
  <Copy className="w-3.5 h-3.5" />
</button>

// ✅ Semantic HTML
<button type="button">Cancel</button>
<button type="submit">Submit</button>

// ✅ Disabled state feedback
<Button disabled>Can't use this</Button>
```

#### Referensi & Resources

- **Official shadcn/ui Docs**: [https://ui.shadcn.com/docs](https://ui.shadcn.com/docs)
- **shadcn/ui Components**: Button, Input, Textarea, Select, Dropdown, Accordion, Dialog, Sheet, Popover, etc.
- **lucide-react Icons**: [https://lucide.dev](https://lucide.dev) (1000+ open-source icons)
- **Tailwind CSS v4**: [https://tailwindcss.com](https://tailwindcss.com) (Utility-first CSS)
- **Radix UI**: [https://www.radix-ui.com](https://www.radix-ui.com) (Unstyled, accessible primitives)

**Workflow untuk UI improvement:**

1. Lihat existing component di `src/renderer/src/components/ui/` — sudah ada Button, Input, Dropdown, Accordion, Sheet, Dialog
2. Identifikasi bagian UI yang bisa direfactor: replace custom styled divs dengan shadcn components
3. Update className ke semantic tokens: `bg-background`, `text-foreground`, `border-border`, dll.
4. Test di semua theme mode (light, dark, dim) dengan `bun run dev`
5. Commit dengan `refactor: improve UI with shadcn components and semantic tokens`

---

### AgentRouter — Error `400 content-blocked` (WAF)

AgentRouter.org memfilter **seluruh body request** (system prompt, history, tool definitions, tool results, bukan hanya pesan user terakhir). Filter ini ada di **gateway**, jadi semua model (DeepSeek, GLM, Claude, dll.) bisa kena error yang sama.

**Yang sudah diimplementasi (ISSUE-032):**

| Layer         | File                                                        | Peran                                                                   |
| ------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| Sanitasi teks | `src/main/providers/agentrouter-sanitize.ts`                | `sanitizeForAgentRouter()` — ubah kata/frasa terblokir sebelum API call |
| Provider      | `src/main/providers/agentrouter-provider.ts`                | Terapkan sanitasi ke messages, tools, tool args                         |
| System prompt | `src/main/ipc.ts` → `buildSystemPrompt(..., 'agentrouter')` | Varian **English**; hindari menyebut kata terblokir literal             |
| Tool results  | `src/main/ipc.ts`                                           | `trimToolResultForAgentRouter()` saat provider = agentrouter            |
| Cap payload   | `agentrouter-sanitize.ts`                                   | `capAgentRouterMessages()`, limit per tool result                       |

**Penting:** UI/SQLite menyimpan teks **asli**. Hanya outbound payload ke AgentRouter yang disanitasi.

#### Dua jenis pemicu

| Jenis                       | Gejala                                     | Contoh                                                                 |
| --------------------------- | ------------------------------------------ | ---------------------------------------------------------------------- |
| **A. Kata/frasa WAF**       | Gagal di turn awal, payload kecil (~6KB)   | `spesifiknya`, `bantu kamu`, `LLM type` salah diganti ke `LLM edition` |
| **B. Tool + payload besar** | Turn 1 OK, gagal setelah agent pakai tools | `readFile`/`gitLog` bawa `ISSUES.md`, `content-blocked`, dll.          |

Pertanyaan user yang terlihat “polos” sering **bukan** penyebab langsung — yang ikut terkirim: history + 13 tool definitions + hasil tool.

#### Workflow saat error muncul lagi

1. **Kumpulkan bukti:** pesan user, apakah ada `Tool call` di log Electron, ukuran `Content: XXXXX chars`.
2. **Clear chat** lalu ulangi — jika masih gagal di pesan pertama → jenis A; jika hanya setelah tool → jenis B.
3. **Isolasi sumber:** system prompt, assistant reply sebelumnya, tool descriptions, tool output.
4. **Reproduksi lokal:**
   ```bash
   bun scratch/test-agentrouter-sanitize.ts
   ```
   Tambah test case dengan teks persis yang memicu error.
5. **Perbaiki** di `sanitizeForAgentRouter()` + `BLOCKED_PATTERNS` + test case.
6. **Restart penuh** `bun run dev` (main process tidak hot-reload) + clear chat + tes ulang.

#### Aturan saat menambah pola sanitasi

- Frasa panjang **dulu**, global/substring **belakangan** (contoh: `spesifikasi` → `spek-fitur` sebelum `spesifik` → `rinci`).
- **Jangan** ganti ke frasa pengganti yang juga diblokir WAF (contoh: ~~`LLM edition`~~ → gunakan `LLM type`).
- WAF bisa match **substring** (contoh: `spesifik` di dalam `spesifiknya`) — `\bspesifik\b` saja tidak cukup.
- System prompt AgentRouter **jangan** menyebut kata terblokir, meski sebagai instruksi “jangan sebut …”.
- `detectBlockedPatterns()` hanya daftar yang sudah diketahui — API bisa tetap 400 meski array kosong.

#### Trigger yang sudah terdokumentasi

- `bantu [kata]`, `bahasa [kata]`, `membantu` (substring `bantu …`)
- `mengerjakan`, `menjelajahi`, `kerjain`
- `deepseek`, `seek`, `variant`, `spesifik` / infleksi (`spesifiknya`)
- `upstream`, `upstream provider`, `model ID`, `model spesifik`
- `indonesian`, `content-blocked`, `agentrouter`, `provider`
- Jangan gunakan `LLM edition` — gunakan `LLM type`

#### Jika jenis B (tool payload)

- Turunkan cap di `agentrouter-sanitize.ts`: `AGENTROUTER_MAX_TOOL_RESULT_CHARS`, `AGENTROUTER_MAX_TOOL_MESSAGE_CHARS`, `AGENTROUTER_MAX_MESSAGES_JSON_CHARS`.
- Pastikan `trimToolResultForAgentRouter` aktif di `ipc.ts` untuk provider agentrouter.
- Pertimbangkan redact path sensitif atau batasi `readFile` untuk dokumen internal.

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
   bun run typecheck
   bun run format
   bun run lint
   bun run build
   bun scratch/test-agentrouter-sanitize.ts   # jika ubah agentrouter-sanitize.ts
   ```

5. **Testing IPC handler baru**
   - Handler di `src/main/ipc.ts`
   - Type di `packages/shared/src/types/ipc.d.ts`
   - Expose di `src/preload/index.ts`
   - Call dari renderer: `window.api.feature.action()`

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

**Solusi:**

- Verify tool terdaftar di `toolRegistry` (modul di `src/main/tools/`)
- Check console log untuk error message
- Verify project path di-pass dengan benar ke agent

#### Issue: Git Command Tidak Berfungsi

**Solusi:**

- Verify `cwd: projectRoot` di-pass ke execSync
- Verify project path adalah valid git repository
- Lihat error handling di `src/main/tools/git-tools.ts`

#### Issue: AgentRouter `400 content-blocked`

Lihat section [AgentRouter — Error `400 content-blocked`](#agentrouter--error-400-content-blocked-waf) di atas.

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

- **`src/main/ipc.ts`** — IPC handlers, agent execution loop, system prompt builder
- **`src/main/providers/`** — ProviderGateway (`agentrouter-provider.ts`, `gemini-provider.ts`, …)
- **`src/main/providers/agentrouter-sanitize.ts`** — WAF bypass untuk AgentRouter
- **`src/main/tools/`** — Tool registry (filesystem, git, terminal)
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

## 📖 Referensi

- **[PRD.md](./PRD.md)** — Product spec, roadmap, arsitektur, status fase
- **ISSUES.md** — Task breakdown lokal (jangan di-push)
- **scratch/test-agentrouter-sanitize.ts** — Regression test sanitasi AgentRouter
- [Vercel AI SDK](https://sdk.vercel.ai/) · [Electron](https://www.electronjs.org/docs) · [Zustand](https://github.com/pmndrs/zustand) · [better-sqlite3](https://github.com/WiseLibs/better-sqlite3)

---

## 🔄 Update File Ini

Saat menemukan pattern implementasi baru (bukan status fase — itu di PRD):

1. Tambah ke **Detail Implementasi Kunci**
2. Untuk trigger WAF AgentRouter baru → update section AgentRouter + test di `scratch/`
3. Keep file ini fokus pada **how to develop**, bukan **what to build**

**Last Updated:** 2026-06-07 (Added source code documentation and function signature rules)
