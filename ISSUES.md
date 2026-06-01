# ISSUES — MyAgent UI Enhancement Tasks

> Panduan step-by-step untuk AI Agent junior. Kerjakan secara berurutan. Gunakan **Bun** sebagai package manager. Semua instruksi dalam Bahasa Indonesia. Baca setiap bagian dengan seksama sebelum mulai coding.

---

## Cara Baca File Ini

- ✅ SELESAI — Task sudah dikerjakan dan berfungsi
- 🔲 BELUM — Task belum dikerjakan
- ⚙️ SEBAGIAN — Task sudah dikerjakan sebagian

Setiap issue berisi:

- **Deskripsi** — Apa yang harus dibuat
- **Konteks** — File mana yang perlu dibaca dulu
- **Langkah** — Step konkret yang harus dikerjakan
- **Hasil** — Kriteria selesai

---

## ISSUE-000: Context Memory — AI Agent Mengingat Conversation History

**Status:** ✅ SELESAI

**Deskripsi:**

Saat ini AI Agent TIDAK mengingat conversation history sebelumnya. Setiap kali user mengirim pesan baru, agent hanya melihat pesan terbaru saja, bukan seluruh conversation history. Akibatnya:

- User tanya "apa maksud dari source code yang kamu implementasikan sebelumnya?" → Agent menjawab "Saya tidak memiliki memori tentang source code yang saya implementasikan sebelumnya"
- Agent tidak bisa melanjutkan pekerjaan dari conversation sebelumnya
- Setiap conversation terasa seperti percakapan baru

**Masalah Root Cause:**

Di `src/main/ipc.ts` pada handler `agent:execute` (baris 220), `contents` array hanya berisi pesan user terbaru:

```typescript
const contents: Content[] = [{ role: 'user', parts: [{ text: prompt }] }]
```

Seharusnya, sebelum menambah pesan user baru, kita harus load conversation history dari database dan tambahkan ke `contents`.

---

### Konteks — Baca File Ini Dulu

1. `src/main/ipc.ts` — Lihat handler `agent:execute` (baris ~165-400). Fokus pada:

- Baris 220: Inisialisasi `contents` array
- Baris 236-243: Panggilan `ai.models.generateContent()`
- Perhatikan bahwa conversation history TIDAK diload dari database

2. `src/main/db.ts` — Lihat tabel `conversations`:

- Kolom: `id`, `project_id`, `agent_id`, `role` (user/assistant/tool), `content`, `created_at`
- Ini adalah tempat conversation history disimpan

3. `src/renderer/src/components/ChatPanel.tsx` — Lihat bagaimana `loadHistory()` digunakan:

- Baris 55-65: `useEffect` yang load history saat project/agent berubah
- Ini membuktikan bahwa history sudah disimpan di database

---

### Langkah 1 — Pahami Flow Saat Ini

Buka `src/main/ipc.ts` dan baca handler `agent:execute` (mulai baris ~165):

1. **Baris 220**: `const contents: Content[] = [{ role: 'user', parts: [{ text: prompt }] }]`

- Ini hanya berisi pesan user terbaru
- TIDAK ada conversation history

2. **Baris 236-243**: Panggilan `ai.models.generateContent()`

- Hanya mengirim `contents` yang berisi pesan terbaru
- Gemini API tidak tahu tentang conversation sebelumnya

---

### Langkah 2 — Load Conversation History dari Database

Sebelum baris 220, tambahkan kode untuk load conversation history:

```typescript
// ── 4a. Load conversation history dari database ──────────────────
const contents: Content[] = []

// Jika ada project dan agent, load history
if (projectId && agentId) {
  const conversationHistory = db
    .prepare(
      `SELECT role, content FROM conversations 
       WHERE project_id = ? AND agent_id = ? 
       ORDER BY created_at ASC`
    )
    .all(projectId, agentId) as Array<{ role: string; content: string }>

  // Tambahkan setiap pesan ke contents
  for (const msg of conversationHistory) {
    contents.push({
      role: msg.role as 'user' | 'assistant',
      parts: [{ text: msg.content }]
    })
  }
}

// Tambahkan pesan user terbaru
contents.push({ role: 'user', parts: [{ text: prompt }] })
```

**Penjelasan:**

- Query database untuk ambil semua conversation history untuk project+agent ini
- Urutkan berdasarkan `created_at` (oldest first) agar Gemini API melihat flow yang benar
- Tambahkan setiap pesan ke `contents` array
- Terakhir, tambahkan pesan user terbaru

---

### Langkah 3 — Batasi History Agar Tidak Terlalu Panjang

Jika conversation history terlalu panjang, bisa melebihi token limit. Tambahkan batasan:

```typescript
// ── 4a. Load conversation history dari database (dengan batasan) ──
const contents: Content[] = []
const MAX_HISTORY_MESSAGES = 20 // Ambil 20 pesan terakhir saja

if (projectId && agentId) {
  const conversationHistory = db
    .prepare(
      `SELECT role, content FROM conversations 
       WHERE project_id = ? AND agent_id = ? 
       ORDER BY created_at ASC
       LIMIT ?`
    )
    .all(projectId, agentId, MAX_HISTORY_MESSAGES) as Array<{ role: string; content: string }>

  for (const msg of conversationHistory) {
    contents.push({
      role: msg.role as 'user' | 'assistant',
      parts: [{ text: msg.content }]
    })
  }
}

contents.push({ role: 'user', parts: [{ text: prompt }] })
```

---

### Langkah 4 — Test Context Memory

Setelah implementasi, test dengan flow ini:

1. **Conversation 1:**

- User: "Buatkan function untuk hitung fibonacci"
- Agent: (menghasilkan code fibonacci)

2. **Conversation 2:**

- User: "Apa maksud dari code yang kamu buat sebelumnya?"
- Agent: **SEHARUSNYA** bisa menjawab dengan mereferensi code fibonacci dari conversation 1

**Expected Result:**

- Agent bisa menjawab dengan context dari conversation sebelumnya
- Agent tidak lagi mengatakan "Saya tidak memiliki memori tentang..."

---

### Langkah 5 — Verifikasi Database

Untuk memastikan conversation history tersimpan dengan benar:

```bash
# Buka database
sqlite3 ~/.myagent/data.db

# Lihat isi conversations table
SELECT id, role, content, created_at FROM conversations ORDER BY created_at DESC LIMIT 10;
```

Pastikan:

- Setiap pesan user dan assistant tersimpan
- `role` column berisi 'user' atau 'assistant'
- `created_at` terurut dengan benar

---

### Hasil yang Diharapkan

- Conversation history diload dari database sebelum mengirim ke Gemini API
- Agent bisa mereferensi conversation sebelumnya
- Agent tidak lagi mengatakan "Saya tidak memiliki memori tentang..."
- Batasan 20 pesan terakhir diterapkan untuk menghindari token limit
- TypeScript compile tanpa error (`npm run typecheck`)
- Build sukses (`npm run build`)
- Test dengan multiple conversations untuk memastikan context memory bekerja

---

## ISSUE-001: Artifact Detection & Extraction

**Status:** 🔲 BELUM

**Deskripsi:**

Saat AI Agent menghasilkan response yang mengandung konten besar seperti dokumen markdown panjang, diagram mermaid, atau kode yang bisa disimpan, response tersebut harus bisa di-extract sebagai "artifact" — file terpisah yang disimpan ke `.workspace/artifacts/` dan tercatat di database SQLite.

Tujuannya: User tidak perlu copy-paste manual, cukup klik "Save as Artifact" dan konten tersimpan otomatis.

---

### Konteks — Baca File Ini Dulu

Sebelum mulai, baca file-file ini:

1. `src/main/db.ts` — Lihat tabel `artifacts`:

- Kolom: `id TEXT`, `project_id TEXT`, `type TEXT`, `title TEXT`, `path TEXT`, `created_by_agent TEXT`, `created_at DATETIME`
- Type artifact yang valid: `markdown`, `mermaid`, `patch`, `plan`

2. `src/main/ipc.ts` — Lihat pola handler yang sudah ada. Kamu akan menambah handler baru di sini.
3. `src/preload/index.ts` — Lihat struktur `api` object. Kamu akan menambah group `artifact`.
4. `packages/shared/src/types/ipc.d.ts` — Kamu akan menambah interface `artifact` di sini.
5. `src/renderer/src/components/MarkdownResponse.tsx` — Ini component yang render response AI. Kamu akan modifikasi component ini untuk tambah tombol "Save as Artifact".
6. `src/renderer/src/components/ChatPanel.tsx` — Lihat bagaimana `MarkdownResponse` digunakan.

---

### Langkah 1 — Tambah IPC Handlers di `src/main/ipc.ts`

Buka `src/main/ipc.ts`. Di dalam fungsi `registerIpcHandlers()`, tambahkan handler berikut:

```typescript
// ── Artifact handlers ────────────────────────────────────────
ipcMain.handle('artifact:save', async (_, { projectId, agentId, type, title, content }) => {
  if (!projectId) throw new Error('projectId diperlukan')

  const id = randomUUID()

  // Buat folder artifacts jika belum ada
  const project = db.prepare('SELECT path FROM projects WHERE id = ?').get(projectId) as
    | { path: string }
    | undefined
  if (!project) throw new Error('Project tidak ditemukan')

  const artifactsDir = join(project.path, '.workspace', 'artifacts')
  if (!existsSync(artifactsDir)) {
    mkdirSync(artifactsDir, { recursive: true })
  }

  // Tentukan ekstensi berdasarkan type
  const ext = type === 'mermaid' ? '.mmd' : type === 'patch' ? '.patch' : '.md'
  const filename = `${id}${ext}`
  const filePath = join(artifactsDir, filename)

  // Tulis konten ke file
  writeFileSync(filePath, content, 'utf-8')

  // Simpan metadata ke database
  db.prepare(
    'INSERT INTO artifacts (id, project_id, type, title, path, created_by_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)'
  ).run(id, projectId, type, title, filePath, agentId || null)

  return { success: true, id, path: filePath }
})

ipcMain.handle('artifact:list', async (_, { projectId }) => {
  if (!projectId) return []
  return db
    .prepare('SELECT * FROM artifacts WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId)
})

ipcMain.handle('artifact:get', async (_, { id }) => {
  const artifact = db.prepare('SELECT * FROM artifacts WHERE id = ?').get(id) as
    | { path: string }
    | undefined
  if (!artifact) throw new Error('Artifact tidak ditemukan')

  const content = readFileSync(artifact.path, 'utf-8')
  return { ...artifact, content }
})

ipcMain.handle('artifact:delete', async (_, { id }) => {
  const artifact = db.prepare('SELECT path FROM artifacts WHERE id = ?').get(id) as
    | { path: string }
    | undefined
  if (artifact && existsSync(artifact.path)) {
    unlinkSync(artifact.path)
  }
  db.prepare('DELETE FROM artifacts WHERE id = ?').run(id)
  return { success: true }
})
```

Pastikan import berikut ada di bagian atas `ipc.ts`:

```typescript
import { existsSync, mkdirSync, writeFileSync, readFileSync, unlinkSync } from 'fs'
import { join } from 'path'
```

---

### Langkah 2 — Update Preload di `src/preload/index.ts`

Tambahkan group `artifact` ke dalam `contextBridge.exposeInMainWorld('api', {...})`:

```typescript
artifact: {
  save: (data: { projectId: string; agentId?: string; type: string; title: string; content: string }) =>
    ipcRenderer.invoke('artifact:save', data),
  list: (projectId: string) =>
    ipcRenderer.invoke('artifact:list', { projectId }),
  get: (id: string) =>
    ipcRenderer.invoke('artifact:get', { id }),
  delete: (id: string) =>
    ipcRenderer.invoke('artifact:delete', { id }),
},
```

---

### Langkah 3 — Update Type Definitions di `packages/shared/src/types/ipc.d.ts`

Tambahkan interface `artifact` ke dalam `IpcApi`:

```typescript
artifact: {
  save: (data: {
    projectId: string
    agentId?: string
    type: 'markdown' | 'mermaid' | 'patch' | 'plan'
    title: string
    content: string
  }) => Promise<{ success: boolean; id: string; path: string }>
  list: (projectId: string) => Promise<Array<{
    id: string
    project_id: string
    type: string
    title: string
    path: string
    created_by_agent: string | null
    created_at: string
  }>>
  get: (id: string) => Promise<{
    id: string
    type: string
    title: string
    path: string
    content: string
  }>
  delete: (id: string) => Promise<{ success: boolean }>
}
```

---

### Langkah 4 — Buat Fungsi Detect Artifact di `MarkdownResponse.tsx`

Buat fungsi `detectArtifactType(content)` yang mendeteksi apakah konten layak dijadikan artifact:

````typescript
function detectArtifactType(content: string): 'markdown' | 'mermaid' | 'plan' | null {
  // Detect mermaid diagram
  if (/```mermaid/i.test(content)) return 'mermaid'

  // Detect markdown document (ada heading utama + panjang > 500 chars)
  if (/^#\s+.+/m.test(content) && content.length > 500) return 'markdown'

  // Detect task plan (ada banyak checklist items)
  const checklistCount = (content.match(/^[-*]\s+\[[ x]\]/gm) || []).length
  if (checklistCount >= 3) return 'plan'

  return null
}
````

Lalu tambahkan tombol "Save as Artifact" di bagian atas/bawah component:

````typescript
// Tambah prop baru
interface Props {
  content: string
  projectId?: string
  agentId?: string
}

export default function MarkdownResponse({ content, projectId, agentId }: Props) {
  const [saved, setSaved] = useState(false)
  const artifactType = detectArtifactType(content)

  const handleSaveArtifact = async () => {
    if (!projectId || !artifactType) return

    // Generate title dari heading pertama atau 50 char pertama
    const headingMatch = content.match(/^#\s+(.+)/m)
    const title = headingMatch ? headingMatch[1] : content.substring(0, 50).trim()

    // Untuk mermaid, ekstrak hanya bagian mermaid-nya
    const saveContent = artifactType === 'mermaid'
      ? (content.match(/```mermaid([\s\S]*?)```/)?.[1] || content).trim()
      : content

    await window.api.artifact.save({
      projectId,
      agentId,
      type: artifactType,
      title,
      content: saveContent
    })

    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div>
      {/* Save as Artifact button — hanya muncul jika terdeteksi sebagai artifact */}
      {artifactType && projectId && (
        <div className="flex justify-end mb-2">
          <button
            onClick={handleSaveArtifact}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/20 transition-colors"
          >
            {saved ? '✓ Tersimpan!' : '💾 Save as Artifact'}
          </button>
        </div>
      )}

      {/* ... existing ReactMarkdown rendering ... */}
    </div>
  )
}
````

---

### Langkah 5 — Update ChatPanel untuk Pass Props ke MarkdownResponse

Di `src/renderer/src/components/ChatPanel.tsx`, update cara memanggil `MarkdownResponse`:

```typescript
// Sebelum:
<MarkdownResponse content={msg.content} />

// Sesudah:
<MarkdownResponse
  content={msg.content}
  projectId={activeProject?.id}
  agentId={activeAgent?.id}
/>
```

---

### Langkah 6 — Buat Component ArtifactList

Buat file baru: `src/renderer/src/components/ArtifactList.tsx`

Component ini menampilkan daftar artifact yang sudah disimpan untuk project aktif. Tampilkan:

- Nama artifact (title)
- Type badge (markdown / mermaid / plan)
- Tanggal dibuat
- Tombol untuk buka / hapus artifact

---

### Hasil yang Diharapkan

- Response AI yang panjang dan terstruktur muncul tombol "Save as Artifact"
- Artifact tersimpan ke file di `.workspace/artifacts/`
- Metadata artifact tercatat di SQLite
- ArtifactList menampilkan daftar artifact per project
- Artifact bisa dihapus dari ArtifactList
- TypeScript compile tanpa error (`npm run typecheck`)
- Build sukses (`npm run build`)

---

## ISSUE-002: Mermaid Diagram Rendering

**Status:** 🔲 BELUM

**Depends on:** ISSUE-001 (untuk save diagram sebagai artifact)

**Deskripsi:**

Saat AI Agent menghasilkan response yang mengandung kode Mermaid (dalam triple backtick dengan label `mermaid`), blok tersebut harus di-render menjadi diagram visual — bukan ditampilkan sebagai plain text code. Diagram harus bisa di-zoom, di-download, dan disimpan sebagai artifact.

---

### Konteks — Baca File Ini Dulu

1. `src/renderer/src/components/MarkdownResponse.tsx` — Component yang render response AI. Kamu akan menambah component `MermaidBlock` di sini untuk replace code block biasa.
2. `src/renderer/src/components/ChatPanel.tsx` — Lihat bagaimana MarkdownResponse dipakai.
3. Dokumentasi Mermaid.js: [https://mermaid.js.org/](https://mermaid.js.org/)

---

### Langkah 1 — Install Mermaid

```bash
bun add mermaid
bun add -d @types/mermaid
```

---

### Langkah 2 — Buat Component MermaidBlock

Buat file baru: `src/renderer/src/components/MermaidBlock.tsx`

```typescript
import { useEffect, useRef, useState } from 'react'
import mermaid from 'mermaid'

// Inisialisasi mermaid sekali saja
mermaid.initialize({
  startOnLoad: false,
  theme: 'dark',
  darkMode: true,
  themeVariables: {
    primaryColor: '#10b981',      // emerald-500
    background: '#18181b',        // zinc-900
    mainBkg: '#27272a',           // zinc-800
    nodeBorder: '#3f3f46',        // zinc-700
    lineColor: '#71717a',         // zinc-500
    textColor: '#e4e4e7',         // zinc-200
    edgeLabelBackground: '#27272a',
  }
})

interface Props {
  code: string              // Raw mermaid code
  projectId?: string        // Untuk save artifact
  agentId?: string
}

export default function MermaidBlock({ code, projectId, agentId }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [svg, setSvg] = useState<string>('')
  const [error, setError] = useState<string>('')
  const [copied, setCopied] = useState(false)
  const [saved, setSaved] = useState(false)
  const id = useRef(`mermaid-${Math.random().toString(36).slice(2)}`)

  useEffect(() => {
    const render = async () => {
      try {
        setError('')
        const { svg: renderedSvg } = await mermaid.render(id.current, code.trim())
        setSvg(renderedSvg)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal render diagram')
      }
    }
    render()
  }, [code])

  const handleCopyCode = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleDownloadSVG = () => {
    const blob = new Blob([svg], { type: 'image/svg+xml' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'diagram.svg'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleSaveArtifact = async () => {
    if (!projectId) return
    await window.api.artifact.save({
      projectId,
      agentId,
      type: 'mermaid',
      title: 'Mermaid Diagram',
      content: code
    })
    setSaved(true)
    setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="my-4 rounded-lg border border-zinc-700 overflow-hidden bg-zinc-900">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-3 py-2 bg-zinc-800 border-b border-zinc-700">
        <span className="text-xs text-zinc-400 font-mono">mermaid diagram</span>
        <div className="flex items-center gap-2">
          <button
            onClick={handleCopyCode}
            className="text-xs px-2 py-1 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-300 transition-colors"
          >
            {copied ? '✓ Copied' : 'Copy Code'}
          </button>
          <button
            onClick={handleDownloadSVG}
            disabled={!svg}
            className="text-xs px-2 py-1 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-300 transition-colors disabled:opacity-40"
          >
            Download SVG
          </button>
          {projectId && (
            <button
              onClick={handleSaveArtifact}
              className="text-xs px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/20 transition-colors"
            >
              {saved ? '✓ Saved' : '💾 Save'}
            </button>
          )}
        </div>
      </div>

      {/* Diagram / Error */}
      <div className="p-4 overflow-auto min-h-[100px] flex items-center justify-center">
        {error ? (
          <div className="text-red-400 text-sm font-mono">{error}</div>
        ) : svg ? (
          <div
            ref={containerRef}
            dangerouslySetInnerHTML={{ __html: svg }}
            className="max-w-full"
          />
        ) : (
          <div className="text-zinc-500 text-sm">Rendering diagram...</div>
        )}
      </div>
    </div>
  )
}
```

---

### Langkah 3 — Integrate MermaidBlock ke MarkdownResponse

Di `src/renderer/src/components/MarkdownResponse.tsx`, update code block handler untuk detect mermaid:

```typescript
import MermaidBlock from './MermaidBlock'

// Di dalam components prop ReactMarkdown, update handler `code`:
code: ({ inline, className, children }: any) => {
  const match = /language-(\w+)/.exec(className || '')
  const language = match ? match[1] : ''

  // Jika mermaid → render diagram
  if (!inline && language === 'mermaid') {
    return (
      <MermaidBlock
        code={String(children).replace(/\n$/, '')}
        projectId={projectId}
        agentId={agentId}
      />
    )
  }

  // Inline code
  if (inline) {
    return (
      <code className="bg-zinc-800 text-emerald-400 px-1.5 py-0.5 rounded text-sm font-mono">
        {children}
      </code>
    )
  }

  // Regular code block
  // ... existing code block rendering ...
}
```

---

### Langkah 4 — Test Dengan Prompt

Test dengan mengirim prompt ke AI Agent:

```
buatkan contoh diagram ERD untuk sistem blog dengan mermaid
```

Response harus menampilkan diagram yang sudah di-render, bukan plain text kode mermaid.

---

### Hasil yang Diharapkan

- Code block dengan label `mermaid` di-render sebagai diagram visual
- Diagram menggunakan dark theme sesuai dengan app
- Tombol "Copy Code" berfungsi (copy mermaid syntax)
- Tombol "Download SVG" berfungsi
- Tombol "Save" menyimpan ke artifact (jika ada projectId)
- Jika syntax mermaid error, tampilkan pesan error yang jelas
- TypeScript compile tanpa error
- Build sukses

---

## ISSUE-003: Code Block Enhancement

**Status:** 🔲 BELUM

**Depends on:** MarkdownResponse.tsx sudah ada (sudah ada)

**Deskripsi:**

Saat ini code block di response AI hanya punya tombol "Copy". Perlu ditambahkan:

1. **Tombol Copy yang lebih baik** — dengan ikon dan feedback visual yang jelas
2. **Line numbers** — nomor baris di setiap code block
3. **Filename hint** — jika AI mention nama file di atas code block, tampilkan sebagai header
4. **Word wrap toggle** — toggle antara wrap dan no-wrap untuk baris panjang
5. **Expand/collapse** — code block panjang (>20 baris) di-collapse by default dengan tombol "Show more"

---

### Konteks — Baca File Ini Dulu

1. `src/renderer/src/components/MarkdownResponse.tsx` — Bagian `code` di dalam `components` prop. Kamu akan memodifikasi ini secara signifikan.

---

### Langkah 1 — Buat Component EnhancedCodeBlock

Buat file baru: `src/renderer/src/components/EnhancedCodeBlock.tsx`

```typescript
import { useState } from 'react'

const MAX_LINES_COLLAPSED = 20

interface Props {
  code: string
  language: string
  filename?: string   // Optional filename dari context AI
}

export default function EnhancedCodeBlock({ code, language, filename }: Props) {
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [wordWrap, setWordWrap] = useState(false)

  const lines = code.split('\n')
  const isLong = lines.length > MAX_LINES_COLLAPSED
  const displayedCode = isLong && !expanded
    ? lines.slice(0, MAX_LINES_COLLAPSED).join('\n')
    : code

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="my-4 rounded-lg border border-zinc-700 overflow-hidden bg-zinc-900 text-sm">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-zinc-800 border-b border-zinc-700">
        <div className="flex items-center gap-2">
          {/* Dots dekoratif seperti terminal */}
          <span className="w-2.5 h-2.5 rounded-full bg-red-500/60" />
          <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/60" />
          <span className="w-2.5 h-2.5 rounded-full bg-green-500/60" />

          {/* Filename atau language label */}
          {filename ? (
            <span className="text-xs text-zinc-300 font-mono ml-2">{filename}</span>
          ) : language ? (
            <span className="text-xs text-zinc-500 font-mono ml-2">{language}</span>
          ) : null}
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-1.5">
          {/* Word wrap toggle */}
          <button
            onClick={() => setWordWrap(!wordWrap)}
            title={wordWrap ? 'Disable word wrap' : 'Enable word wrap'}
            className={`text-xs px-2 py-1 rounded transition-colors ${
              wordWrap
                ? 'bg-emerald-600/20 text-emerald-400 border border-emerald-500/20'
                : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'
            }`}
          >
            Wrap
          </button>

          {/* Copy button */}
          <button
            onClick={handleCopy}
            className="flex items-center gap-1 text-xs px-2 py-1 rounded bg-zinc-700 hover:bg-zinc-600 text-zinc-300 transition-colors"
          >
            {copied ? (
              <span className="text-emerald-400">✓ Copied!</span>
            ) : (
              <span>Copy</span>
            )}
          </button>
        </div>
      </div>

      {/* Code with line numbers */}
      <div className="overflow-x-auto relative">
        <pre className={`flex ${wordWrap ? 'whitespace-pre-wrap' : ''}`}>
          {/* Line numbers */}
          <div className="select-none text-right pr-4 pl-3 py-4 text-zinc-600 font-mono leading-6 border-r border-zinc-800 bg-zinc-900/50 min-w-[3rem]">
            {displayedCode.split('\n').map((_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>

          {/* Code content */}
          <code
            className={`language-${language} flex-1 py-4 pl-4 pr-6 leading-6 font-mono text-zinc-300`}
          >
            {displayedCode}
          </code>
        </pre>

        {/* Expand/collapse untuk code panjang */}
        {isLong && (
          <div
            className={`absolute bottom-0 left-0 right-0 flex items-end justify-center pb-3 ${
              !expanded
                ? 'h-20 bg-gradient-to-t from-zinc-900 to-transparent'
                : 'pt-2'
            }`}
          >
            <button
              onClick={() => setExpanded(!expanded)}
              className="text-xs px-4 py-1.5 rounded-full bg-zinc-700 hover:bg-zinc-600 text-zinc-300 border border-zinc-600 transition-colors shadow-lg"
            >
              {expanded
                ? `▲ Collapse (${lines.length} lines)`
                : `▼ Show all ${lines.length} lines`}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
```

---

### Langkah 2 — Integrate ke MarkdownResponse

Di `src/renderer/src/components/MarkdownResponse.tsx`, update handler `code` untuk gunakan `EnhancedCodeBlock`:

```typescript
import EnhancedCodeBlock from './EnhancedCodeBlock'

// Di dalam components prop ReactMarkdown:
code: ({ inline, className, children }: any) => {
  const match = /language-(\w+)/.exec(className || '')
  const language = match ? match[1] : ''
  const codeString = String(children).replace(/\n$/, '')

  // Mermaid → render diagram
  if (!inline && language === 'mermaid') {
    return <MermaidBlock code={codeString} projectId={projectId} agentId={agentId} />
  }

  // Inline code
  if (inline) {
    return (
      <code className="bg-zinc-800 text-emerald-400 px-1.5 py-0.5 rounded text-[0.8em] font-mono">
        {children}
      </code>
    )
  }

  // Regular code block → Enhanced
  return <EnhancedCodeBlock code={codeString} language={language} />
}
```

---

### Langkah 3 — Tambah Syntax Highlighting

Integrasikan `rehype-highlight` agar kode ter-highlight dengan benar. Pastikan CSS highlight.js sudah di-import di MarkdownResponse.tsx:

```typescript
import 'highlight.js/styles/atom-one-dark.css'
```

Di dalam `EnhancedCodeBlock`, tambahkan class `hljs` ke elemen `code`:

```typescript
<code className={`language-${language} hljs flex-1 ...`}>
```

---

### Langkah 4 — Detect Filename dari Context

AI sering menulis sesuatu seperti:

````
Berikut isi file `src/index.ts`:
```typescript
...
````

````

Kamu perlu detect pola ini. Update component `MarkdownResponse` untuk parsing paragraph sebelum code block dan cek apakah mengandung filename pattern:

Pattern yang perlu di-detect:
- `file \`src/index.ts\``
- `\`src/index.ts\`:`
- `File: src/index.ts`

Jika terdeteksi, pass sebagai prop `filename` ke `EnhancedCodeBlock`.

---

### Hasil yang Diharapkan

- [ ] Code block memiliki header dengan dots dekoratif dan language label
- [ ] Line numbers tampil di kiri code
- [ ] Tombol "Copy" dengan feedback visual "✓ Copied!" berfungsi
- [ ] Tombol "Wrap" toggle word wrap berfungsi
- [ ] Code block dengan > 20 baris di-collapse by default dengan tombol "Show all N lines"
- [ ] Tombol "Collapse" berfungsi untuk collapse kembali
- [ ] Syntax highlighting berfungsi untuk bahasa umum (TypeScript, Python, Go, SQL, bash)
- [ ] TypeScript compile tanpa error
- [ ] Build sukses

---

## ⚠️ Aturan Wajib untuk AI Agent Junior

### Sebelum Mulai Coding

1. **Baca seluruh ISSUE ini dari awal sampai akhir**
2. **Baca semua file yang disebutkan di bagian "Konteks"**
3. **Jangan mulai coding sampai kamu paham semua konteks**

### Saat Coding

1. **Gunakan Bun** untuk install package — `bun add <package>`
2. **Jangan pernah gunakan npm install** — project ini pakai Bun
3. **Selalu jalankan typecheck sebelum test**:
   ```bash
   npm run typecheck
````

1. **Selalu build setelah typecheck berhasil**:

```bash
 npm run build
```

2. **Jika ada TypeScript error** — fix dulu sebelum lanjut, jangan di-skip dengan `// @ts-ignore`

### Setelah Selesai

1. Update status ISSUE ini dari `🔲 BELUM` menjadi `✅ SELESAI`
2. Tambahkan catatan di bawah status jika ada hal penting

### File yang TIDAK Boleh Diubah

- `src/main/db.ts` — Jangan ubah skema migration yang sudah ada, hanya tambah migration baru
- `.gitignore` — Jangan ubah
- `AGENTS.md` — Jangan ubah

### File yang Boleh Diubah

- `src/main/ipc.ts` — Tambah handler baru
- `src/preload/index.ts` — Tambah expose baru
- `packages/shared/src/types/ipc.d.ts` — Tambah type baru
- `src/renderer/src/components/`\* — Modifikasi atau buat component baru

---

## ISSUE-R02: Theme System Refactor — Scalable Design Token Architecture

**Status:** 🔲 BELUM DIKERJAKAN

**Detail Plan:** [`ISSUE-R02.md`](./ISSUE-R02.md)

Refactor sistem theme agar aplikasi lebih mudah dikembangkan saat UI semakin besar. Rencana ini memakai pendekatan semantic design tokens berbasis CSS variables, theme registry, persisted theme preference, dan migrasi bertahap dari hardcoded color utilities ke token seperti `background`, `foreground`, `panel`, `muted`, `primary`, `border`, `code`, `terminal`, dan `artifact`.

**Referensi utama yang digunakan:**

- shadcn/ui theming: semantic CSS variables seperti `background`, `foreground`, `primary`, `muted`, `border`, dan pola `name` / `name-foreground`.
- Tailwind CSS theme variables: utility classes sebagai API untuk design tokens dan CSS variables yang bisa dibaca dari JavaScript.
- Design token architecture: primitive → semantic → component tokens untuk mencegah style drift.

**Target ringkas:**

- Theme tersedia: `system`, `light`, `dark`, `dim`.
- Theme preference persisted dan diterapkan sebelum React render.
- Komponen utama memakai semantic Tailwind token, bukan hardcoded `zinc`/`gray`/`neutral`/`slate` structural colors.
- Mermaid, code block, artifact, dan terminal mengambil warna dari theme token.
- Guardrails ditambahkan ke `AGENTS.md` setelah implementasi.

---

## ISSUE-R03: Terminal CLI Integration — PTY Daemon, xterm UI, and Agent Tools

**Status:** 🔲 BELUM DIKERJAKAN

**Source of Truth:** `PRD.md` section 15 Terminal System, section 20 IPC Contract, section 21 Security & Approval Model.

### Tujuan

Integrasikan terminal CLI sebagai controlled execution environment yang bisa dipakai oleh user dan AI agent. Implementasi harus bertahap supaya aman, bisa di-debug, dan konsisten dengan arsitektur Electron saat ini:

1. Terminal daemon di main process menggunakan `node-pty`.
2. Terminal UI di renderer menggunakan xterm.js.
3. IPC bridge yang typed dan whitelist-only melalui preload.
4. Session lifecycle: `Create -> Active -> Detached -> Resumed or Ended -> Destroyed`.
5. Agent terminal tools (`terminal_exec`, `terminal_read_output`, `terminal_send_input`) melalui ToolRegistry dan approval gate.
6. Persistence metadata session dan best-effort resume.
7. Credential injection ditunda sebagai fase future sesuai PRD.

### Referensi yang Dikumpulkan

#### Context7 — `node-pty` (`/microsoft/node-pty`)

Poin penting:

- `pty.spawn(shell, args, options)` dipakai untuk membuat pseudoterminal.
- Options utama: `name: 'xterm-256color'`, `cols`, `rows`, `cwd`, `env`, `encoding`.
- Output dibaca via `ptyProcess.onData((data) => ...)`.
- Exit dibaca via `ptyProcess.onExit(({ exitCode, signal }) => ...)`.
- Input dikirim via `ptyProcess.write(data)`, gunakan `\r` untuk Enter.
- Resize via `ptyProcess.resize(cols, rows)`.
- Termination via `ptyProcess.kill()` atau graceful pattern `write('exit\r')` lalu force kill jika perlu.

#### Context7 — xterm.js (`/xtermjs/xterm.js`)

Poin penting:

- Renderer membuat `new Terminal()` lalu `terminal.open(containerElement)`.
- Data dari PTY ditulis ke UI via `terminal.write(data)`.
- Input user dikirim ke backend via `terminal.onData((data) => ...)`.
- `FitAddon` digunakan untuk menyesuaikan ukuran terminal dengan container.
- Terminal perlu `dispose()` saat component unmount.
- Pattern umum: `pty.onData(data => term.write(data)); term.onData(data => pty.write(data));`.

#### Web Search / Exa Fallback

Catatan: pencarian Exa beberapa kali timeout, jadi referensi tambahan diverifikasi dengan web search fallback.

Poin penting dari referensi resmi/community:

- Contoh resmi `microsoft/node-pty/examples/electron` memakai `node-pty` di main process dan xterm.js di renderer process, dihubungkan melalui IPC.
- Electron security docs menekankan `nodeIntegration: false`, `contextIsolation: true`, expose API whitelist-only, dan validasi payload IPC.
- xterm.js security guide menekankan bahwa terminal memberi power besar ke host system, sehingga integrasi terminal harus menerapkan privilege dan access guard secara ketat.

### Kondisi Project Saat Ini

- Dependency `node-pty` sudah ada di `package.json`.
- Dependency xterm belum ada dan perlu ditambahkan:
  - `@xterm/xterm`
  - `@xterm/addon-fit`
  - opsional future: `@xterm/addon-web-links`, `@xterm/addon-search`, `@xterm/addon-serialize`
- `src/main/index.ts` sudah melakukan smoke log `node-pty`.
- `src/main/ipc.ts` masih punya placeholder:
  - `terminal:spawn` mengembalikan `'session-1'`
  - `terminal:list` mengembalikan `[]`
- `src/preload/index.ts` sudah expose terminal API awal, tapi perlu diperbaiki agar typed dan listener mengembalikan cleanup.
- `packages/shared/src/types/ipc.d.ts` sudah punya type terminal minimal, tapi perlu diperluas.
- `src/renderer/src/App.tsx` masih menampilkan `Terminal — Coming soon`.
- Database sudah punya table `terminal_sessions` dengan metadata dasar.

### Arsitektur Target

```txt
src/main/
├── terminal/
│   ├── terminal-manager.ts       # owns node-pty processes and session registry
│   ├── terminal-types.ts         # main-process terminal types
│   ├── terminal-safety.ts        # command classifier and approval metadata
│   └── terminal-log-service.ts   # ring buffer + optional DB/file persistence
├── ipc.ts                        # registers terminal IPC handlers/events
└── tools.ts / tool-registry.ts   # terminal tools exposed to agents

src/preload/
└── index.ts                      # typed terminal bridge

packages/shared/src/types/
└── ipc.d.ts                      # shared terminal IPC payload/event types

src/renderer/src/
├── components/terminal/
│   ├── TerminalView.tsx          # main terminal tab view
│   ├── TerminalTabs.tsx          # session tabs and status
│   ├── TerminalPane.tsx          # xterm wrapper
│   └── TerminalToolbar.tsx       # spawn/kill/clear/cwd/status controls
├── hooks/terminal/
│   ├── useTerminalSessions.ts
│   └── useXterm.ts
└── types/terminal.ts             # renderer-only terminal UI types
```

### IPC Contract Target

Handlers:

```txt
terminal:spawn
terminal:list
terminal:attach
terminal:write
terminal:resize
terminal:kill
terminal:exec
terminal:read-output
```

Events:

```txt
terminal:data
terminal:exit
terminal:error
terminal:status
approval:requested
approval:resolved
```

Payload draft:

```ts
interface TerminalSpawnRequest {
  projectId: string
  cwd?: string
  shell?: string
  cols?: number
  rows?: number
  title?: string
  agentId?: string
}

interface TerminalSessionInfo {
  id: string
  projectId: string
  shell: string
  cwd: string
  status: 'active' | 'detached' | 'ended'
  pid?: number
  title?: string
  startedAt: string
  endedAt?: string | null
  exitCode?: number | null
  signal?: number | string | null
}

interface TerminalDataEvent {
  sessionId: string
  data: string
}

interface TerminalExitEvent {
  sessionId: string
  exitCode: number | null
  signal: number | string | null
}
```

### Sub-steps Implementasi

#### R03-A: Install xterm dependencies

**Status:** 🔲 BELUM DIKERJAKAN

Gunakan Bun sesuai project rules:

```bash
bun add @xterm/xterm @xterm/addon-fit
```

Catatan:

- Jangan gunakan `npm install`.
- Pastikan native module `node-pty` tetap bisa dibuild oleh Electron (`electron-builder install-app-deps` / existing postinstall).
- Import CSS xterm di component atau entry CSS:

```ts
import '@xterm/xterm/css/xterm.css'
```

#### R03-B: Buat TerminalManager di main process

**Status:** 🔲 BELUM DIKERJAKAN

Buat:

```txt
src/main/terminal/terminal-manager.ts
src/main/terminal/terminal-types.ts
```

Responsibilities:

- Menentukan default shell:
  - macOS/Linux: `process.env.SHELL || 'bash'`
  - Windows: `powershell.exe` atau `cmd.exe`
- Spawn PTY via `node-pty`.
- Simpan active sessions di `Map<string, TerminalRuntimeSession>`.
- Emit output ke renderer via `webContents.send('terminal:data', ...)`.
- Emit exit/error/status event.
- Maintain ring buffer output per session untuk `attach` dan `read-output`.
- Update `terminal_sessions.status` saat exit/kill.
- Validasi cwd harus berada di project path atau explicit project root.

API internal draft:

```ts
class TerminalManager {
  spawn(request: TerminalSpawnRequest, webContents: WebContents): TerminalSessionInfo
  list(projectId?: string): TerminalSessionInfo[]
  attach(
    sessionId: string,
    webContents: WebContents
  ): { session: TerminalSessionInfo; buffer: string[] }
  write(sessionId: string, data: string): void
  resize(sessionId: string, cols: number, rows: number): void
  kill(sessionId: string): void
  readOutput(sessionId: string, lines?: number): string[]
}
```

#### R03-C: Implement terminal IPC handlers and events

**Status:** 🔲 BELUM DIKERJAKAN

Update `src/main/ipc.ts`:

- Replace placeholder `terminal:spawn` dan `terminal:list`.
- Tambahkan handlers:
  - `terminal:attach`
  - `terminal:write`
  - `terminal:resize`
  - `terminal:kill`
  - `terminal:exec`
  - `terminal:read-output`
- Validasi payload semua handler.
- Return structured result `{ success: true, data }` atau throw error yang jelas.
- Pastikan `terminal:write` dan `terminal:resize` bisa tetap low-latency. Boleh menggunakan `ipcMain.on`, tapi tetap validasi payload.

#### R03-D: Update preload bridge and IPC types

**Status:** 🔲 BELUM DIKERJAKAN

Update:

```txt
src/preload/index.ts
packages/shared/src/types/ipc.d.ts
```

Rules:

- Preload expose API whitelist-only.
- Semua event listener mengembalikan cleanup function.
- Renderer tidak boleh akses `ipcRenderer` mentah untuk terminal.
- Tambahkan type untuk spawn/list/attach/kill/readOutput/data/exit/error/status.

Preload target:

```ts
terminal: {
  spawn: (request) => ipcRenderer.invoke('terminal:spawn', request),
  list: (projectId?: string) => ipcRenderer.invoke('terminal:list', { projectId }),
  attach: (sessionId: string) => ipcRenderer.invoke('terminal:attach', { sessionId }),
  write: (sessionId: string, data: string) => ipcRenderer.send('terminal:write', { sessionId, data }),
  resize: (sessionId: string, cols: number, rows: number) => ipcRenderer.send('terminal:resize', { sessionId, cols, rows }),
  kill: (sessionId: string) => ipcRenderer.invoke('terminal:kill', { sessionId }),
  readOutput: (sessionId: string, lines?: number) => ipcRenderer.invoke('terminal:read-output', { sessionId, lines }),
  onData: (callback) => { ... return cleanup },
  onExit: (callback) => { ... return cleanup },
  onError: (callback) => { ... return cleanup }
}
```

#### R03-E: Build Terminal UI with xterm.js

**Status:** 🔲 BELUM DIKERJAKAN

Create:

```txt
src/renderer/src/components/terminal/TerminalView.tsx
src/renderer/src/components/terminal/TerminalTabs.tsx
src/renderer/src/components/terminal/TerminalPane.tsx
src/renderer/src/components/terminal/TerminalToolbar.tsx
src/renderer/src/hooks/terminal/useTerminalSessions.ts
src/renderer/src/hooks/terminal/useXterm.ts
src/renderer/src/types/terminal.ts
```

UI requirements:

- Replace `Terminal — Coming soon` in `App.tsx`.
- Spawn session for active project.
- Show tabs for active/detached/ended sessions.
- Attach to existing session and replay ring buffer.
- xterm receives `terminal:data` by `sessionId`.
- xterm input sends `terminal:write`.
- FitAddon calculates cols/rows; send resize to PTY.
- Dispose xterm instance and event listeners on unmount.
- Use theme tokens:
  - `bg-terminal`
  - `text-terminal-foreground`
  - `border-border`
  - `bg-panel`
  - `text-muted-foreground`

#### R03-F: Session metadata persistence and best-effort resume

**Status:** 🔲 BELUM DIKERJAKAN

Use existing `terminal_sessions` table for MVP metadata.

Minimal persistence:

- `id`
- `project_id`
- `shell`
- `cwd`
- `status`
- `started_at`
- `ended_at`

Optional future migration:

```sql
ALTER TABLE terminal_sessions ADD COLUMN title TEXT;
ALTER TABLE terminal_sessions ADD COLUMN pid INTEGER;
ALTER TABLE terminal_sessions ADD COLUMN exit_code INTEGER;
ALTER TABLE terminal_sessions ADD COLUMN signal TEXT;
ALTER TABLE terminal_sessions ADD COLUMN cols INTEGER DEFAULT 80;
ALTER TABLE terminal_sessions ADD COLUMN rows INTEGER DEFAULT 24;
```

Optional output persistence:

```sql
CREATE TABLE IF NOT EXISTS terminal_logs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  data TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(session_id) REFERENCES terminal_sessions(id)
);
```

MVP decision:

- Simpan ring buffer in-memory dulu untuk attach saat app masih hidup.
- DB/file terminal logs bisa ditambahkan setelah UI stabil.
- Best-effort resume hanya attach ke process yang masih ada di `TerminalManager`; jika app restart, tampilkan session lama sebagai `ended/detached` dengan metadata.

#### R03-G: Add terminal tools to ToolRegistry

**Status:** 🔲 BELUM DIKERJAKAN

Tambahkan tools sesuai PRD:

```ts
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

Integration rules:

- Tools masuk ke provider-agnostic ToolRegistry, bukan hardcoded provider-specific path.
- `terminal_exec` menggunakan session agent/project, bukan arbitrary shell tanpa project context.
- Output command dibatasi ukuran dan timeout untuk mencegah context bloat.
- Tool result menyertakan `sessionId`, `exitCode?`, `timedOut?`, dan tail output.
- Interactive commands dapat dilanjutkan dengan `terminal_send_input`.

#### R03-H: Implement approval gate and safety classifier

**Status:** 🔲 BELUM DIKERJAKAN

Buat:

```txt
src/main/terminal/terminal-safety.ts
```

Classify commands:

| Risk        | Examples                                                                  | Behavior                                           |
| ----------- | ------------------------------------------------------------------------- | -------------------------------------------------- |
| safe        | `pwd`, `ls`, `git status`, `npm test`, `bun test`                         | Execute if agent has `terminal_execute` permission |
| caution     | `npm install`, `bun add`, `git checkout`, long-running commands           | Ask approval depending safety mode                 |
| destructive | `rm -rf`, `drop table`, `truncate`, `git push --force`, credential export | Always require explicit approval                   |

Rules:

- Respect agent `permissions` and `safety_mode`.
- `safe` mode blocks terminal tools.
- `approval` mode asks before terminal execution.
- `autonomous` mode can execute non-destructive allowed commands, but destructive always requires approval.
- Emit `approval:requested` and wait for `approval:resolved` before execution.
- Log command classification without leaking secrets.

#### R03-I: Agent ↔ Terminal UX

**Status:** 🔲 BELUM DIKERJAKAN

Renderer should show when agent runs terminal command:

- Activity/tool call item shows command, risk level, status, duration, and output summary.
- User can jump from tool call to related terminal session.
- Approval modal displays:
  - agent name
  - command
  - cwd/project
  - risk level
  - reason
  - allow once / deny
- Terminal output should stream live while agent command runs.

#### R03-J: Hardening and cleanup

**Status:** 🔲 BELUM DIKERJAKAN

- Prevent session leaks on app close: kill or detach based user preference.
- Remove listeners when BrowserWindow closes.
- Debounce resize events.
- Cap ring buffer per session, e.g. last 5,000 lines or max byte size.
- Redact likely secrets from logs/output previews.
- Do not send raw credential values to renderer.
- Add clear error messages for missing shell, invalid cwd, killed process, and timeout.

### Urutan Pengerjaan

1. Install `@xterm/xterm` and `@xterm/addon-fit` with Bun.
2. Build `TerminalManager` with spawn/write/data/resize/kill/list/readOutput.
3. Replace terminal IPC placeholders and update preload/types.
4. Build `TerminalView` + `TerminalPane` xterm UI.
5. Wire terminal tab in `App.tsx`.
6. Add session attach/list/replay ring buffer.
7. Persist session metadata in DB.
8. Add ToolRegistry terminal tools.
9. Add approval gate and command classifier.
10. Add agent tool-call UX linking to terminal session.
11. Add hardening: cleanup, debounce, output caps, redaction.
12. Run typecheck and build.

### Verification

Commands:

```bash
npm run typecheck
npm run build
```

Manual tests:

- Open Terminal tab and spawn shell for current project.
- Run `pwd`, `ls`, `git status`, and confirm output streams live.
- Type interactively and verify input reaches PTY.
- Resize window and verify terminal dimensions update.
- Kill session and verify `terminal:exit` event + DB status update.
- Switch tabs away/back and attach to same session.
- Start long-running command and send Ctrl+C.
- Agent with terminal permission can request `terminal_exec`.
- Agent without permission is blocked.
- Destructive command asks explicit approval.
- `safe` safety mode blocks terminal execution.

### File yang Kemungkinan Diubah

```txt
package.json
bun.lock
src/main/ipc.ts
src/main/db.ts
src/main/terminal/terminal-manager.ts
src/main/terminal/terminal-types.ts
src/main/terminal/terminal-safety.ts
src/main/terminal/terminal-log-service.ts
src/main/tools.ts
src/main/tool-registry.ts
src/preload/index.ts
packages/shared/src/types/ipc.d.ts
src/renderer/src/App.tsx
src/renderer/src/components/terminal/TerminalView.tsx
src/renderer/src/components/terminal/TerminalTabs.tsx
src/renderer/src/components/terminal/TerminalPane.tsx
src/renderer/src/components/terminal/TerminalToolbar.tsx
src/renderer/src/hooks/terminal/useTerminalSessions.ts
src/renderer/src/hooks/terminal/useXterm.ts
src/renderer/src/types/terminal.ts
```

### Risiko

- `node-pty` adalah native module; build/rebuild Electron harus konsisten.
- Terminal memberi akses besar ke host system; approval dan permission gate wajib.
- Output terminal bisa sangat besar dan membebani context/renderer jika tidak dibatasi.
- PTY process bisa leak jika window/app close tidak dibersihkan.
- Cross-platform shell behavior berbeda antara macOS/Linux/Windows.
- Full process resume setelah app restart tidak realistis untuk MVP; gunakan best-effort metadata state.

### Acceptance Criteria

- User bisa membuka terminal UI dan menjalankan shell interaktif.
- `terminal:spawn`, `write`, `resize`, `kill`, `list`, `attach`, dan `read-output` berjalan melalui preload API typed.
- Output PTY stream ke renderer via `terminal:data` dengan `sessionId`.
- Session metadata tersimpan di `terminal_sessions`.
- Terminal UI memakai semantic theme tokens yang sudah selesai direfactor.
- Agent terminal tools tersedia melalui ToolRegistry.
- Approval gate berjalan untuk terminal execution sesuai safety mode.
- Destructive command selalu butuh explicit approval.
- `npm run typecheck` sukses.
- `npm run build` sukses.

---

# COMPLETED ISSUES (Phase 1)

## ✅ ISSUE-000: Context Memory — COMPLETED

**Implementation:**

- Added conversation history loading from database before agent execution
- User message saved BEFORE loading history (critical fix)
- Gemini API role conversion: 'assistant' → 'MODEL'
- Max 20 messages history limit to prevent token overflow

**Files Modified:**

- `src/main/ipc.ts` - Added context memory loading logic (section 3b)

**Test Status:** ✅ PASSED

- Agent can reference previous conversations
- Context memory works across multiple prompts
- No API errors with role conversion

---

## ✅ ISSUE-Copy Button: Plain Text Extraction — COMPLETED

**Problem:** Copying code blocks resulted in `[object Object]` instead of actual code

**Implementation:**

- Created `extractTextFromChildren()` helper function
- Recursively extracts plain text from React elements
- Handles syntax-highlighted code correctly

**Files Modified:**

- `src/renderer/src/components/MarkdownResponse.tsx` - Added text extraction logic

**Test Status:** ✅ PASSED

- Copy button now copies plain code text
- No `[object Object]` in copied content
- Works with syntax highlighting

---

## ✅ ISSUE-AI Response Text: Missing After Tool Execution — COMPLETED

**Problem:** AI response text was missing after tool execution, only showing "Agent completed execution"

**Implementation:**

- Added logic to check if last response only contains function calls
- Sends final request WITHOUT tools to get text response
- Ensures AI explanation is always displayed

**Files Modified:**

- `src/main/ipc.ts` - Added final response extraction (section 5b)

**Test Status:** ✅ PASSED

- AI response text always displayed
- Explanation shown after tool execution
- No missing responses

---

## ✅ ISSUE-Zoom Shortcuts: Cmd+- Not Working — COMPLETED

**Problem:** Cmd++ (zoom in) worked but Cmd+- (zoom out) didn't work

**Implementation:**

- Added explicit keyboard event handler in main process
- Handles Cmd/Ctrl + Plus/Minus/0 shortcuts
- Prevents default browser behavior

**Files Modified:**

- `src/main/index.ts` - Added zoom shortcut handler (baris 38-55)

**Test Status:** ✅ PASSED

- Cmd/Ctrl + + (zoom in) works
- Cmd/Ctrl + - (zoom out) works
- Cmd/Ctrl + 0 (reset zoom) works

---

## ✅ ISSUE-Code Block Copy UX: Better Feedback — COMPLETED

**Problem:** Copy button didn't provide clear visual feedback

**Implementation:**

- Added "✓ Copied!" message with green background
- Auto-reset after 2 seconds
- Smooth transitions with Tailwind CSS
- Better encourages using button instead of manual selection

**Files Modified:**

- `src/renderer/src/components/MarkdownResponse.tsx` - Improved copy button UX

**Test Status:** ✅ PASSED

- Visual feedback clear and immediate
- Auto-reset works correctly
- Better UX overall

---

## ISSUE-R01: Refactor — ProviderGateway, ToolRegistry, Service Extraction

**Status:** 🔲 BELUM

**Goal:** Pecah `ipc.ts` (26KB god file) menjadi service modules. Extract AI provider logic ke ProviderGateway agar menambah provider baru (OpenAI, Anthropic, Ollama) semudah implement 1 interface. IPC contract ke renderer TIDAK berubah.

**Scope:** Main process only. Preload dan renderer tidak perlu dimodifikasi.

---

### Target Struktur Akhir

```
src/main/
├── ipc.ts                          # Thin — hanya register routes, delegate ke services
├── db.ts                           # Tidak berubah
├── logger.ts                       # Tidak berubah
├── safe-storage.ts                 # Tidak berubah
├── index.ts                        # Tidak berubah
├── providers/
│   ├── types.ts                    # ModelProvider interface, GenerateRequest, StreamEvent, dll
│   ├── provider-gateway.ts         # Registry + routing: getProvider(id), listProviders()
│   ├── gemini-provider.ts          # Implement ModelProvider untuk @google/genai
│   └── openai-provider.ts          # Implement ModelProvider untuk OpenAI (openai package)
├── tools/
│   ├── types.ts                    # ToolDefinition interface (provider-agnostic)
│   ├── tool-registry.ts            # Register, list, execute tools — provider-agnostic
│   ├── filesystem-tools.ts         # readFile, listFiles, searchCode
│   └── git-tools.ts               # gitStatus, gitLog, gitDiff, gitBranch, gitRemote
└── services/
    ├── agent-service.ts            # agent:execute logic (agentic loop, streaming, tool calls)
    ├── conversation-service.ts     # conversation:list/save/clear + history loading
    ├── project-service.ts          # project:list/create/delete + workspace init
    └── model-service.ts            # models:list (fetch available models from active providers)
```

---

### Sub-steps

#### R01-A: Provider Interface & Types

Buat `src/main/providers/types.ts`:

```typescript
export interface ModelProvider {
  id: string // 'gemini' | 'openai' | 'anthropic' | 'ollama'
  name: string // Display name
  isConfigured(): boolean // Has API key?
  listModels(): Promise<ModelInfo[]>
  generate(req: GenerateRequest): Promise<GenerateResult>
}

export interface ModelInfo {
  id: string // e.g. 'gemini-2.5-flash', 'gpt-4o'
  name: string // Display name
  provider: string
}

export interface GenerateRequest {
  model: string
  system?: string
  messages: Message[]
  tools?: ToolDefinition[]
}

export interface Message {
  role: 'user' | 'assistant' | 'tool'
  content: string
  toolCalls?: ToolCall[]
  toolResults?: ToolResult[]
}

export interface GenerateResult {
  text: string
  toolCalls?: ToolCall[]
  finishReason: string
  usage?: { inputTokens: number; outputTokens: number }
}

export interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface ToolResult {
  callId: string
  name: string
  result: Record<string, unknown>
}
```

---

#### R01-B: ToolRegistry (Provider-Agnostic)

Buat `src/main/tools/types.ts`:

```typescript
export interface ToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown> // JSON Schema
}
```

Buat `src/main/tools/tool-registry.ts`:

- `registerTool(def: ToolDefinition, handler: ToolHandler)`
- `listTools(): ToolDefinition[]`
- `executeTool(name, args, context): Promise<Record<string, unknown>>`
- `toGeminiFormat(): Tool[]` — convert ke `@google/genai` FunctionDeclaration
- `toOpenAIFormat(): ChatCompletionTool[]` — convert ke OpenAI format

Pindahkan logic dari `tools.ts`:

- `src/main/tools/filesystem-tools.ts` — readFile, listFiles, searchCode
- `src/main/tools/git-tools.ts` — gitStatus, gitLog, gitDiff, gitBranch, gitRemote

---

#### R01-C: GeminiProvider

Buat `src/main/providers/gemini-provider.ts`:

- Extract `createGeminiClient()`, `fetchModelsViaRest()`, model filtering/sorting
- Implement `ModelProvider.generate()` — convert internal Message format ke Gemini Content format
- Implement `ModelProvider.listModels()` — return normalized ModelInfo[]
- Handle Gemini-specific: role mapping ('assistant' → 'model'), functionCall/functionResponse parts

---

#### R01-D: OpenAI Provider

Install: `bun add openai`

Buat `src/main/providers/openai-provider.ts`:

- Implement `ModelProvider` interface
- `listModels()` — return curated list (gpt-4o, gpt-4o-mini, o3, o4-mini)
- `generate()` — convert Message → OpenAI ChatCompletionMessage, handle tool_calls response
- API key dari safeStorage (key name: `openai-api-key`)

---

#### R01-E: ProviderGateway

Buat `src/main/providers/provider-gateway.ts`:

- `registerProvider(provider: ModelProvider)`
- `getProvider(id: string): ModelProvider`
- `getProviderForModel(modelId: string): ModelProvider` — resolve model → provider
- `listAllModels(): ModelInfo[]` — aggregate dari semua configured providers
- Auto-register GeminiProvider dan OpenAIProvider on init

---

#### R01-F: Service Extraction

`**src/main/services/conversation-service.ts`:\*\*

- `saveMessage(projectId, agentId, role, content)`
- `loadHistory(projectId, agentId, limit)`
- `clearHistory(projectId, agentId?)`

`**src/main/services/project-service.ts`:\*\*

- `listProjects()`
- `createProject(id, name, path)` + workspace init
- `deleteProject(id)` + cascade delete

`**src/main/services/agent-service.ts`:\*\*

- Extract agentic loop dari `agent:execute`
- Terima `ProviderGateway` dan `ToolRegistry` sebagai dependency
- Handle: build system prompt, load history, execute loop, save response, emit events

`**src/main/services/model-service.ts`:\*\*

- `listModels()` — delegate ke ProviderGateway.listAllModels()

---

#### R01-G: Slim Down ipc.ts

Refactor `ipc.ts` menjadi thin router:

```typescript
export function registerIpcHandlers(): void {
  // Settings
  ipcMain.handle('settings:get-api-key', () => getApiKey())
  ipcMain.handle('settings:set-api-key', (_, key) => saveApiKey(key))

  // Models
  ipcMain.handle('models:list', () => modelService.listModels())

  // Agent
  ipcMain.handle('agent:execute', (event, params) => agentService.execute(event, params))
  ipcMain.handle('agent:stop', (_, agentId) => agentService.stop(agentId))

  // Projects
  ipcMain.handle('project:list', () => projectService.list())
  ipcMain.handle('project:create', (_, data) => projectService.create(data))
  ipcMain.handle('project:delete', (_, id) => projectService.delete(id))

  // Conversations
  ipcMain.handle('conversation:list', (_, p) => conversationService.list(p))
  ipcMain.handle('conversation:save', (_, d) => conversationService.save(d))
  ipcMain.handle('conversation:clear', (_, p) => conversationService.clear(p))

  // ... etc
}
```

---

### Urutan Pengerjaan

1. **R01-A** → Types dulu (no breaking change)
2. **R01-B** → ToolRegistry + extract filesystem/git tools
3. **R01-C** → GeminiProvider (extract dari ipc.ts, test masih jalan)
4. **R01-F** → Service extraction (conversation, project, model)
5. **R01-E** → ProviderGateway (wire GeminiProvider)
6. **R01-G** → Slim ipc.ts (delegate semua ke services)
7. **R01-D** → OpenAI provider (proof-of-concept, second provider)

### Verification per Step

- `bun run typecheck` harus pass
- `bun run build` harus pass
- App harus tetap berfungsi sama (IPC contract tidak berubah)
- Test manual: kirim prompt → agent respond → tool calls work

### Dependency Baru

- `openai` — OpenAI SDK (untuk R01-D)

### Catatan

- IPC contract (preload + renderer) TIDAK berubah
- Database schema TIDAK berubah
- Logger tetap dipakai, hanya import path berubah
- `safe-storage.ts` tetap handle semua API keys (tambah key name untuk OpenAI)
- Setelah refactor selesai, menambah provider baru = 1 file baru yang implement `ModelProvider`

---

## ISSUE-R02: Theme System Refactor — Scalable Design Token Architecture

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi:**
Refactor sistem theme MyAgent menggunakan CSS variables dan direktif `@theme` Tailwind CSS v4 untuk mendukung transisi tema yang skalabel (`system`, `light`, `dark`, `dim`) serta integrasi visual yang konsisten pada seluruh workspace komponen (chat, code block, Mermaid, terminal, dan artifacts).

Detail arsitektur token, token awal, skema bootstrap, serta sub-step pengerjaannya dikelola secara lengkap di berkas rencana [ISSUE-R02.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/ISSUE-R02.md).
