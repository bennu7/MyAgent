# Rencana Implementasi Artifact System & Side-by-Side Workspace

> Dokumen teknis untuk Phase 3A MyAgent: Artifact System, Rich Renderer, dan
> panel workspace berdampingan.
>
> **Status:** Planning
>
> **Tanggal:** 7 Juni 2026
>
> **Rujukan:** `PRD.md` bagian 14 dan Phase 3A, `ISSUES.md` ISSUE-040
>
> **Hasil riset UI:** dokumentasi shadcn/ui melalui Context7 (`/shadcn-ui/ui`)
>
> **Audit terakhir:** diselaraskan dengan perubahan renderer/store yang belum
> di-commit pada 7 Juni 2026

---

## 1. Ringkasan Eksekutif

Artifact System mengubah output AI yang bernilai tinggi, seperti dokumen
Markdown, implementation plan, code review, Mermaid diagram, dan patch, dari
sekadar teks panjang di chat menjadi objek workspace yang:

- dapat disimpan dan dibuka kembali;
- memiliki metadata dan relasi ke project/session/message;
- dapat dilihat berdampingan dengan chat;
- dapat disalin, disimpan, dihapus, dan dibuka di file manager;
- tidak membebani keterbacaan chat utama;
- tidak hilang ketika conversation di-compact;
- dapat dipakai ulang oleh user atau agent pada turn berikutnya.

Keputusan layout utama:

```text
+-----------------------------+----------------------------------+
| Chat                        | Right Workspace Panel            |
|                             |                                  |
| - User/assistant messages   | [ Artifact ] [ Terminal ]        |
| - Artifact reference card  |                                  |
| - Tool-call timeline        | Artifact: Preview / Source       |
|                             | atau                             |
| Composer                    | Terminal session                 |
+-----------------------------+----------------------------------+
```

Implementasi menggunakan satu panel kanan persisten berbasis
`ResizablePanelGroup`. Panel tersebut digeneralisasi dari panel terminal yang
sudah ada. Artifact dan Terminal menjadi dua mode di panel yang sama, bukan
tiga panel yang selalu tampil bersamaan.

Jalur pembuatan artifact:

1. **Primary:** agent memanggil tool terstruktur `createArtifact`.
2. **Secondary:** user memilih `Save as Artifact` pada response atau blok konten
   yang memenuhi heuristik.
3. **Fallback kompatibilitas:** parser marker/tag hanya bila diperlukan pada
   provider yang tidak konsisten melakukan tool calling.

XML streaming bukan mekanisme utama MVP. Runtime saat ini membentuk
`fullResponse` terlebih dahulu, kemudian mengirimkannya ke renderer sebagai
potongan kalimat. Parser incremental akan menambah kompleksitas tanpa memberi
manfaat nyata pada arsitektur streaming saat ini.

---

## 2. Latar Belakang dan Masalah

### 2.1 Masalah Pengguna

Response AI yang berisi laporan, rencana, dokumentasi, diff, atau code block
panjang menyebabkan:

- chat sulit dipindai;
- percakapan dan deliverable tercampur;
- user harus copy-paste secara manual;
- output penting sulit ditemukan kembali;
- dokumen tidak memiliki lifecycle terpisah dari conversation;
- output yang sudah tidak aktif setelah `/compact` sulit dipakai ulang;
- preview Markdown, Mermaid, atau patch dibatasi oleh lebar bubble chat.

### 2.2 Kondisi Repository Saat Ini

Repository sudah memiliki fondasi berikut:

- tabel SQLite `artifacts`, tetapi kolomnya masih minimal;
- `react-resizable-panels` dan panel terminal kanan;
- komponen shadcn/ui `Resizable`, `Tabs`, `ScrollArea`, `Sheet`,
  `DropdownMenu`, `Tooltip`, dan `Button`;
- `MarkdownResponse` berbasis `react-markdown`, `remark-gfm`, dan
  `rehype-highlight`;
- `toolRegistry` yang menerima execution context berisi `projectRoot`,
  `projectId`, `agentId`, `conversationId`, dan `toolCallId`;
- agent runtime sudah dipisahkan ke `src/main/agent/agent-runtime.ts`;
- event streaming dan preload contract yang bisa diperluas;
- `chat-session-store` sekarang memiliki `sessionsByProject`, sehingga beberapa
  project dapat menampilkan cache session secara bersamaan tanpa mengganti
  active project;
- Sidebar mendukung beberapa project yang expanded secara bersamaan;
- `App.tsx` sudah memiliki navigation route/tab `artifacts` dengan placeholder
  Artifact Library;
- `ChatTopBar` sudah memakai shadcn `Button`, `Tooltip`, dan icon Lucide serta
  memiliki placeholder action `Maximize workspace`;
- semantic design tokens untuk theme light, dark, dan dim.

Keterbatasan saat ini:

- belum ada `ArtifactService`;
- belum ada IPC CRUD artifact;
- belum ada artifact tool;
- belum ada renderer store dan panel artifact;
- schema belum menghubungkan artifact ke chat session atau source message;
- `ChatPanel.tsx` masih memiliki state dan lifecycle terminal secara langsung;
- rich preview renderer belum direuse oleh Artifact surface;
- response AI belum memiliki artifact reference yang terstruktur.

### 2.3 Dampak Perubahan Renderer Terbaru

Audit working tree di luar dokumen ini menemukan perubahan yang memengaruhi
rencana:

1. **Project tidak lagi identik dengan satu daftar session aktif.**
   `sessionsByProject` memungkinkan beberapa project berada dalam cache dan
   expanded sekaligus. Artifact Store harus mengikuti pola cache per project
   dan tidak boleh menyimpulkan project artifact hanya dari
   `activeSessionId`.
2. **Sudah ada dua level navigasi UI.**
   Sidebar memiliki route `Artifacts`, sedangkan chat memiliki right panel.
   Artifact System harus menyediakan:
   - Artifact Library sebagai full-page project browser;
   - Artifact Pane sebagai contextual side-by-side preview.
3. **ChatTopBar sudah menjadi toolbar shadcn.**
   Integrasi artifact tidak boleh mengembalikan custom SVG/button lama.
   Kontrak terminal-specific perlu digeneralisasi menjadi workspace panel
   actions.
4. **Project deletion hanya menghapus metadata aplikasi.**
   `ProjectService.delete()` menghapus row `artifacts`, tetapi tidak menghapus
   file di `<project>/.workspace/artifacts/`. Rencana harus mempertahankan
   perilaku aman ini kecuali user secara eksplisit meminta penghapusan file
   project.
5. **Session deletion adalah archive.**
   `ChatSessionService.archiveSession()` mengarsipkan session, conversation,
   dan tool calls. Artifact yang terkait session tidak boleh ikut dihapus.
6. **Rich preview subsystem sudah tersedia di chat renderer.**
   Working tree sekarang sudah memiliki `MarkdownRenderer`, `RichFenceBlock`,
   `MermaidPreview`, `ChartPreview`, `RichPreviewShell`, `chart-schema`,
   `chart-normalizer`, `chart-compiler`, `chart-theme`, dan export IPC
   `svgToPng`. Artifact plan tidak boleh membangun renderer visual dari nol,
   tetapi harus mereuse subsystem tersebut untuk preview artifact.

### 2.4 Matriks Audit Working Tree

| File                                                             | Perubahan saat audit                                                                | Dampak ke rencana Artifact                                                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `src/renderer/src/App.tsx`                                       | `app-main` memakai ukuran persentase; route `artifacts` tetap berupa placeholder    | **Tinggi:** placeholder harus menjadi `ArtifactLibraryView`; full-page Library dan right panel perlu berbagi store |
| `src/renderer/src/components/Sidebar.tsx`                        | multi-project expansion, session cache per project, shortcut create project/session | **Tinggi:** artifact cache/event harus project-aware dan shortcut baru tidak boleh konflik                         |
| `src/renderer/src/components/sidebar/ProjectListCollapsible.tsx` | beberapa project dapat expanded dan menampilkan session masing-masing               | **Tinggi:** prefetch artifact tidak boleh mengubah active project; identity harus membawa `projectId`              |
| `src/renderer/src/stores/chat-session-store.ts`                  | menambah `sessionsByProject` dan `loadSessionsForProject`                           | **Tinggi:** `artifact-store` mengikuti cache per project dan membutuhkan invalidation project/session              |
| `src/renderer/src/components/chat/ChatTopBar.tsx`                | toolbar shadcn, Lucide, Tooltip, placeholder maximize                               | **Tinggi:** props terminal-specific perlu digeneralisasi; maximize dapat membuka full-page active workspace        |
| `src/renderer/src/components/chat/SessionItem.tsx`               | archive confirmation inline dan Escape handling                                     | **Sedang:** memperjelas bahwa session lifecycle adalah archive; artifact tetap dipertahankan                       |
| `src/renderer/src/components/DeleteProjectModal.tsx`             | delete copy dan confirmation diperjelas                                             | **Sedang:** modal perlu membedakan data MyAgent yang dihapus dari file `.workspace/artifacts` yang dipertahankan   |
| `src/renderer/src/components/ProjectCreateModal.tsx`             | nama project dapat diturunkan dari folder                                           | **Rendah:** ArtifactService tetap memakai project path canonical dari DB, bukan nama project                       |
| `src/renderer/src/stores/project-store.ts`                       | penambahan source documentation                                                     | **Rendah:** tidak mengubah API, tetapi delete orchestration perlu membersihkan artifact/session cache              |
| `src/renderer/src/stores/settings-store.ts`                      | penambahan source documentation                                                     | **Rendah:** tidak mengubah behavior; panel width persistence masih dapat ditambahkan di store/settings terpisah    |
| `src/renderer/src/stores/agent-store.ts`                         | penambahan source documentation                                                     | **Tidak langsung:** tidak mengubah Artifact tool/runtime contract                                                  |

Kesimpulan audit:

- tidak ada perubahan main-process schema/runtime yang membatalkan desain tool
  terstruktur;
- desain right panel tetap valid;
- rencana perlu diperluas menjadi dual-surface Artifact Library + contextual
  panel;
- multi-project cache dan lifecycle archive/delete menjadi requirement
  eksplisit, bukan detail implementasi opsional.

---

## 3. Sasaran

### 3.1 Sasaran Fungsional

MVP harus memungkinkan:

1. Agent membuat artifact melalui tool terstruktur.
2. User menyimpan response atau blok konten sebagai artifact.
3. Artifact disimpan sebagai file di `.workspace/artifacts/`.
4. Metadata artifact disimpan di SQLite.
5. Artifact dapat di-list, dibuka, diubah judulnya, dan dihapus.
6. Artifact dapat dilihat di panel kanan berdampingan dengan chat.
7. Artifact dapat ditelusuri pada Artifact Library full-page dari Sidebar.
8. Panel kanan dapat beralih antara Artifact dan Terminal.
9. Chat menampilkan reference card ringkas, bukan seluruh isi artifact.
10. Artifact tetap tersedia setelah `/compact` atau session diarsipkan.
11. Artifact dapat dirender sebagai Markdown, code, Mermaid, patch, atau text.
12. User dapat melihat mode `Preview` dan `Source`.
13. Panel dapat di-resize, collapse, dan mempertahankan ukuran terakhir.

### 3.2 Sasaran Non-Fungsional

- Tidak memperbesar `src/main/ipc.ts`.
- Tidak mengubah behavior terminal yang sudah stabil.
- Tidak mengizinkan model menentukan path filesystem arbitrer.
- Operasi file harus atomic dan aman terhadap path traversal.
- IPC harus memakai kontrak typed di `packages/shared`.
- Store renderer harus session/project aware.
- Cache renderer harus memiliki invalidation eksplisit ketika project dihapus
  atau session diarsipkan.
- Artifact creation harus idempotent untuk retry tool call.
- Rendering konten tidak boleh mengeksekusi HTML atau script.
- UI harus menggunakan semantic design tokens.
- Keyboard navigation dan focus state harus tetap dapat digunakan.

### 3.3 Non-Goals MVP

Hal berikut tidak masuk MVP pertama:

- editor kolaboratif atau WYSIWYG penuh;
- version history lengkap dan diff antarversi;
- live bidirectional editing dengan agent;
- cloud sync;
- semantic search seluruh artifact;
- artifact dependency graph;
- menjalankan code artifact langsung dari preview;
- menampilkan Chat, Artifact, dan Terminal sebagai tiga panel permanen;
- parsing XML incremental per stream chunk;
- auto-save semua response panjang tanpa persetujuan atau tool call eksplisit.

---

## 4. Keputusan Arsitektur

### 4.1 Satu Right Workspace Panel

Panel terminal saat ini diubah menjadi panel workspace generik:

```text
ResizablePanelGroup
├── Chat panel
├── ResizableHandle
└── RightWorkspacePanel
    ├── WorkspacePanelHeader
    ├── mode: artifact
    │   └── ArtifactPane
    └── mode: terminal
        └── TerminalWorkspacePane
```

Alasan:

- memanfaatkan layout yang sudah terbukti;
- menjaga chat tetap menjadi area utama;
- terminal dan artifact sama-sama membutuhkan area horizontal lebar;
- menghindari three-pane layout yang sesak;
- satu lifecycle open/close/resize lebih mudah dipersist;
- responsif lebih mudah karena hanya ada satu secondary panel.

### 4.2 Dua Surface Artifact yang Berbagi Store

Perubahan terbaru pada `App.tsx` sudah menyediakan tab global `artifacts`.
Route tersebut tidak dihapus. Artifact System menggunakan dua surface dengan
sumber data yang sama:

```text
Sidebar > Artifacts
└── ArtifactLibraryView
    ├── seluruh artifact active project
    ├── filter project/session/type
    ├── search dan sorting
    └── detail/preview area yang lebih luas

Chat > RightWorkspacePanel > Artifact
└── ArtifactPane
    ├── artifact yang relevan dengan percakapan aktif
    ├── quick preview/source
    └── aksi kontekstual
```

Aturan:

- Artifact Library adalah tempat browsing dan management utama.
- Right panel adalah preview kontekstual saat user berdiskusi dengan agent.
- Keduanya memakai `artifact-store` dan selection per project yang sama.
- Membuka artifact dari Library tidak harus memaksa user kembali ke chat.
- Aksi `Open beside chat` dari Library memilih artifact, mengganti tab utama ke
  chat, lalu membuka right panel.
- Right panel tidak menggantikan full-page Artifact Library.
- Full-page Artifact Library mengikuti pola `TerminalView`: pertimbangkan tetap
  mounted dan toggle visibility bila preservation state dibutuhkan.

### 4.3 Tool Terstruktur sebagai Jalur Utama

Agent menghasilkan artifact melalui `createArtifact`, bukan dengan menyisipkan
tag XML ke response utama.

Alasan:

- schema argumen dapat divalidasi;
- konten tidak bocor ke chat;
- metadata tersedia tanpa parsing heuristik;
- tool call sudah memiliki persistence dan observability;
- retry dapat dideduplikasi menggunakan `toolCallId` atau `contentHash`;
- provider yang mendukung tool calling dapat bekerja konsisten.

Input yang terlihat oleh model:

```ts
export type ArtifactType =
  | 'markdown'
  | 'mermaid'
  | 'chart'
  | 'plan'
  | 'patch'
  | 'review'
  | 'code'
  | 'terminal-log'
  | 'text'

export interface CreateArtifactToolInput {
  title: string
  type: ArtifactType
  content: string
  suggestedFilename?: string
  language?: string
}
```

`projectId`, `sessionId`, `agentId`, `projectRoot`, dan source execution tidak
boleh menjadi argumen model. Nilai tersebut harus diambil dari context
`toolRegistry.execute()`.

Execution context yang diperlukan:

```ts
export interface ArtifactToolContext {
  projectRoot: string
  projectId: string
  sessionId: string
  agentId: string
  executionMessageId: string
  toolCallId: string
}
```

Agent runtime saat ini belum meneruskan `sessionId` pada tool context dan masih
menggunakan nama `conversationId` untuk execution message. Implementasi perlu
memperjelas kontrak ini tanpa memutus tool lain:

```ts
result = await toolRegistry.execute(toolName, toolArgs, {
  projectRoot,
  projectId,
  sessionId,
  agentId,
  executionMessageId: messageId,
  toolCallId
})
```

### 4.4 Heuristik Tidak Boleh Auto-Save

Heuristik digunakan untuk menawarkan aksi, bukan menyimpan secara diam-diam.

Contoh kandidat:

- Mermaid fenced block;
- `diff` atau `patch` fenced block;
- Markdown dengan heading dan beberapa section;
- checklist terstruktur;
- code block panjang;
- structured review dengan severity/findings;
- response di atas batas panjang tertentu.

Renderer menampilkan:

```text
[Open as Artifact] [Save as Artifact]
```

Auto-save hanya terjadi saat:

- agent secara eksplisit memanggil `createArtifact`; atau
- user menekan `Save as Artifact`.

### 4.5 Parsing Marker sebagai Fallback

Jika provider tertentu buruk dalam tool calling, format marker dapat ditambah
kemudian:

```text
<artifact title="Implementation Plan" type="plan">
...
</artifact>
```

Aturan:

- parser berjalan sekali atas final text;
- gunakan state-machine/parser kecil, bukan regex tunggal untuk konten multiline;
- marker yang malformed tetap ditampilkan sebagai text biasa;
- marker tidak boleh memiliki path;
- hasil parsing melewati validasi yang sama dengan artifact tool;
- fitur berada di module artifact, bukan `ipc.ts`.

---

## 5. Model Data

### 5.1 Schema Saat Ini

Tabel awal:

```sql
CREATE TABLE artifacts (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  type TEXT,
  title TEXT,
  path TEXT,
  created_by_agent TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

Schema tersebut belum cukup untuk session-aware UI, deduplication, source
tracking, soft delete, dan sorting update.

### 5.2 Migration yang Direkomendasikan

Gunakan migration baru, jangan mengubah migration awal yang sudah pernah
dijalankan.

```sql
ALTER TABLE artifacts
  ADD COLUMN session_id TEXT REFERENCES chat_sessions(id) ON DELETE SET NULL;

ALTER TABLE artifacts
  ADD COLUMN source_conversation_id TEXT
    REFERENCES conversations(id) ON DELETE SET NULL;

ALTER TABLE artifacts
  ADD COLUMN source_execution_id TEXT;

ALTER TABLE artifacts
  ADD COLUMN source_tool_call_id TEXT;

ALTER TABLE artifacts
  ADD COLUMN content_hash TEXT;

ALTER TABLE artifacts
  ADD COLUMN language TEXT;

ALTER TABLE artifacts
  ADD COLUMN status TEXT NOT NULL DEFAULT 'active';

ALTER TABLE artifacts
  ADD COLUMN updated_at DATETIME DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX idx_artifacts_project_updated
  ON artifacts(project_id, status, updated_at DESC);

CREATE INDEX idx_artifacts_session_updated
  ON artifacts(session_id, status, updated_at DESC);

CREATE UNIQUE INDEX idx_artifacts_tool_call
  ON artifacts(source_tool_call_id)
  WHERE source_tool_call_id IS NOT NULL;
```

Catatan:

- `source_execution_id` menghubungkan artifact yang dibuat sebelum assistant
  response disimpan.
- `source_conversation_id` diisi setelah assistant message memiliki ID final.
- `source_tool_call_id` adalah idempotency key utama untuk tool retry.
- `content_hash` membantu mendeteksi duplikasi dari manual save atau fallback.
- `status` minimal mendukung `active` dan `deleted`.
- soft delete direkomendasikan agar metadata dan file dapat dipulihkan pada
  tahap berikutnya, tetapi hard delete tetap dapat dipilih untuk MVP bila PRD
  mengharuskan file segera dihapus.

### 5.3 Shared Types

Tambahkan type lintas proses:

```ts
export type ArtifactType =
  | 'markdown'
  | 'mermaid'
  | 'chart'
  | 'plan'
  | 'patch'
  | 'review'
  | 'code'
  | 'terminal-log'
  | 'text'

export type ArtifactStatus = 'active' | 'deleted'

export interface ArtifactSummary {
  id: string
  projectId: string
  sessionId: string | null
  sourceConversationId: string | null
  type: ArtifactType
  title: string
  relativePath: string
  language: string | null
  status: ArtifactStatus
  createdByAgent: string | null
  createdAt: string
  updatedAt: string
}

export interface ArtifactDetail extends ArtifactSummary {
  content: string
}
```

Jangan mengirim absolute project path ke renderer kecuali benar-benar
diperlukan untuk aksi reveal/open. Renderer cukup menerima `relativePath`.

---

## 6. Penyimpanan File

### 6.1 Lokasi

Semua artifact disimpan di:

```text
<projectRoot>/.workspace/artifacts/
```

Contoh:

```text
.workspace/artifacts/
├── implementation-plan--a13f82.md
├── auth-flow--bb2041.mmd
├── security-review--c8107a.md
└── proposed-change--d27a14.patch
```

### 6.2 Extension Mapping

| Type           | Extension                             |
| -------------- | ------------------------------------- |
| `markdown`     | `.md`                                 |
| `plan`         | `.md`                                 |
| `review`       | `.md`                                 |
| `mermaid`      | `.mmd`                                |
| `patch`        | `.patch`                              |
| `code`         | berdasarkan language, fallback `.txt` |
| `terminal-log` | `.log`                                |
| `text`         | `.txt`                                |

### 6.3 Filename

Filename dibangun oleh service, bukan digunakan langsung dari model:

```text
<sanitized-title>--<short-id>.<extension>
```

Aturan sanitasi:

- lowercase;
- spasi menjadi `-`;
- hanya karakter ASCII aman;
- hapus `..`, slash, backslash, control character, dan leading dot;
- batasi panjang basename;
- extension ditentukan dari allowlist type/language;
- `suggestedFilename` hanya hint untuk basename.

### 6.4 Atomic Write

Flow penulisan:

1. Validasi project dan project root.
2. Pastikan `.workspace/artifacts/` berada di bawah project root.
3. Buat directory secara recursive.
4. Tulis ke temporary file di directory yang sama.
5. Flush/close file.
6. Rename temporary file ke final path.
7. Insert metadata SQLite dalam transaction.
8. Jika insert DB gagal, hapus final file sebagai compensating action.

Update content menggunakan pola temp + rename yang sama.

### 6.5 Batas Konten

Tambahkan batas defensif:

- title maksimum: 160 karakter;
- suggested filename maksimum: 120 karakter;
- language maksimum: 40 karakter;
- content maksimum MVP: misalnya 2 MB;
- artifact kosong ditolak;
- trim hanya trailing newline yang tidak diperlukan, jangan mengubah konten
  semantic.

Nilai final harus menjadi constant terpusat dan diuji.

---

## 7. Artifact Service

### 7.1 Lokasi

```text
src/main/artifacts/
├── artifact-service.ts
├── artifact-types.ts
├── artifact-path.ts
├── artifact-detector.ts
└── artifact-parser.ts       # fallback, bukan MVP wajib
```

### 7.2 Public Contract

Karena function krusial memiliki banyak parameter, semua method menggunakan
single object parameter sesuai `AGENTS.md`.

```ts
export interface CreateArtifactInput {
  projectId: string
  projectRoot: string
  sessionId?: string
  sourceConversationId?: string
  sourceExecutionId?: string
  sourceToolCallId?: string
  createdByAgent?: string
  title: string
  type: ArtifactType
  content: string
  suggestedFilename?: string
  language?: string
}

export interface ListArtifactsInput {
  projectId: string
  sessionId?: string
  includeDeleted?: boolean
  limit?: number
  offset?: number
}

export interface GetArtifactInput {
  artifactId: string
  projectId: string
}

export interface UpdateArtifactInput {
  artifactId: string
  projectId: string
  title?: string
  content?: string
}

export interface DeleteArtifactInput {
  artifactId: string
  projectId: string
}
```

Method:

```ts
class ArtifactService {
  create(input: CreateArtifactInput): ArtifactDetail
  list(input: ListArtifactsInput): ArtifactSummary[]
  get(input: GetArtifactInput): ArtifactDetail
  update(input: UpdateArtifactInput): ArtifactDetail
  delete(input: DeleteArtifactInput): void
  linkToConversation(input: LinkArtifactToConversationInput): void
}
```

Bedakan dua lifecycle delete:

- `ArtifactService.delete()` adalah aksi eksplisit terhadap satu artifact dan
  boleh menghapus file setelah confirmation.
- `ProjectService.delete()` saat ini berarti menghapus registrasi dan data
  aplikasi, bukan menghapus source directory user. Integrasi artifact pada
  project deletion hanya menghapus metadata SQLite dan cache renderer; file
  `.workspace/artifacts/` tetap dipertahankan.

Jangan membuat `ProjectService.delete()` memanggil recursive deletion pada
`.workspace/artifacts/` tanpa perubahan requirement dan confirmation UI yang
secara eksplisit menyebut penghapusan file.

### 7.3 Validasi Ownership

Setiap `get`, `update`, dan `delete` harus menggunakan:

```sql
WHERE id = ? AND project_id = ?
```

Jangan mengambil artifact hanya berdasarkan ID. Ini mencegah akses silang
project melalui IPC payload yang dimanipulasi.

### 7.4 Idempotency

Untuk tool creation:

1. Cari `source_tool_call_id`.
2. Jika sudah ada, kembalikan artifact lama.
3. Jangan menulis file baru.

Untuk manual save:

1. Hitung SHA-256 normalized content.
2. Jika artifact aktif dengan hash sama ditemukan dalam session yang sama,
   renderer dapat menawarkan membuka artifact lama.
3. Jangan dedupe lintas project.

---

## 8. Tool Agent

### 8.1 Tool Definition

Lokasi:

```text
src/main/tools/artifact-tools.ts
```

Tool MVP:

- `createArtifact`
- `listArtifacts`
- `readArtifact`

`updateArtifact` dan `deleteArtifact` tidak perlu langsung diberikan kepada
agent pada MVP. User tetap dapat melakukannya melalui UI. Tool mutasi tambahan
dapat masuk setelah approval dan audit behavior tersedia.

### 8.2 Kapan Agent Menggunakan createArtifact

System prompt mengarahkan agent menggunakan tool saat output berupa:

- dokumen atau rencana yang diminta user;
- review/audit terstruktur dan panjang;
- Mermaid diagram;
- patch yang dimaksudkan sebagai deliverable;
- code/config utuh yang lebih cocok menjadi file;
- laporan hasil terminal yang perlu disimpan.

Agent tidak boleh membuat artifact untuk:

- jawaban faktual singkat;
- penjelasan beberapa paragraf;
- status update;
- tool output mentah tanpa nilai jangka panjang;
- setiap code snippet kecil.

### 8.3 Tool Result

Tool mengembalikan payload ringkas:

```ts
export interface CreateArtifactToolResult {
  success: true
  artifact: ArtifactSummary
  created: boolean
}
```

Jangan mengembalikan seluruh content ke model karena model sudah memiliki
content pada argumen tool. Hal ini menghindari pemborosan context window.

### 8.4 Linking ke Assistant Message

Tool dipanggil sebelum assistant response final disimpan, sehingga
`sourceConversationId` belum tersedia.

Flow:

1. Artifact dibuat dengan `sourceExecutionId` dan `sourceToolCallId`.
2. Runtime menyimpan assistant response dan memperoleh `assistantId`.
3. Runtime memanggil:

```ts
artifactService.linkExecutionArtifacts({
  executionMessageId: messageId,
  sourceConversationId: assistantId,
  sessionId
})
```

4. `agent:stream-end` mengirim daftar artifact ID yang dibuat pada execution.

---

## 9. IPC dan Preload

### 9.1 Handler Module

Lokasi:

```text
src/main/ipc/artifact-ipc.ts
```

Registrasi:

```ts
registerArtifactIpcHandlers()
```

Jangan menaruh implementasi CRUD di `src/main/ipc.ts`.

### 9.2 Required IPC

```text
artifact:list
artifact:get
artifact:create
artifact:update
artifact:delete
artifact:reveal
artifact:open
```

`artifact:create` digunakan manual save dari UI. Agent memakai service melalui
tool handler.

### 9.3 Input Contracts

```ts
interface ArtifactListRequest {
  projectId: string
  sessionId?: string
  scope?: 'project' | 'session'
}

interface ArtifactGetRequest {
  projectId: string
  artifactId: string
}

interface ArtifactCreateRequest {
  projectId: string
  sessionId?: string
  sourceConversationId?: string
  title: string
  type: ArtifactType
  content: string
  language?: string
}

interface ArtifactUpdateRequest {
  projectId: string
  artifactId: string
  title?: string
  content?: string
}

interface ArtifactDeleteRequest {
  projectId: string
  artifactId: string
}
```

Renderer tidak mengirim `projectRoot`. Main process mengambil project path dari
database berdasarkan `projectId`.

### 9.4 Event Contracts

Tambahkan event:

```ts
interface AgentArtifactCreatedEvent {
  messageId: string
  sessionId: string
  artifact: ArtifactSummary
}
```

API preload:

```ts
artifact: {
  list: (request: ArtifactListRequest) => Promise<ArtifactSummary[]>
  get: (request: ArtifactGetRequest) => Promise<ArtifactDetail>
  create: (request: ArtifactCreateRequest) => Promise<ArtifactDetail>
  update: (request: ArtifactUpdateRequest) => Promise<ArtifactDetail>
  delete: (request: ArtifactDeleteRequest) => Promise<{ success: true }>
  reveal: (request: ArtifactGetRequest) => Promise<{ success: true }>
  open: (request: ArtifactGetRequest) => Promise<{ success: true }>
  onCreated: (callback: (event: AgentArtifactCreatedEvent) => void) => () => void
}
```

Semua contract ditambahkan ke:

- `packages/shared/src/types/ipc.d.ts`;
- `src/preload/index.ts`;
- renderer global API type bila terpisah.

---

## 10. Agent Runtime Integration

### 10.1 Flow Akhir

```mermaid
sequenceDiagram
    participant U as User
    participant R as Renderer
    participant A as AgentRuntime
    participant T as Artifact Tool
    participant S as ArtifactService
    participant D as SQLite/File

    U->>R: Request document or plan
    R->>A: agent:execute
    A->>T: createArtifact(title, type, content)
    T->>S: create(context + validated args)
    S->>D: Atomic file write + metadata insert
    D-->>S: Artifact record
    S-->>T: ArtifactSummary
    T-->>A: Tool result without full content
    A-->>R: agent:artifact-created
    R->>R: Open right panel in Artifact mode
    A->>D: Save final assistant message
    A->>S: Link artifact to assistant conversation
    A-->>R: Final concise response + artifact reference
```

### 10.2 Final Assistant Response

Setelah tool berhasil, agent diminta memberi response ringkas:

```text
Saya membuat artifact "Rencana Implementasi Authentication".
Silakan tinjau pada panel Artifact.
```

Isi artifact tidak diulang penuh ke chat.

### 10.3 Event Ordering

Event artifact dapat tiba sebelum `agent:stream-end`.

Renderer harus:

1. memasukkan artifact summary ke store;
2. memilih artifact tersebut;
3. membuka panel kanan;
4. mengubah mode ke `artifact`;
5. tidak menghentikan loading state agent;
6. tetap menunggu final response dan `stream-end`.

### 10.4 Cancel dan Failure

- Jika agent dibatalkan setelah artifact berhasil dibuat, artifact tetap valid.
- Jika artifact write gagal, tool result mengembalikan error dan agent dapat
  menjelaskan kegagalan.
- Jika final message gagal disimpan, artifact tetap memiliki
  `sourceExecutionId` dan dapat di-link pada recovery berikutnya.
- Jangan menghapus artifact hanya karena execution dibatalkan.

---

## 11. Renderer State

### 11.1 Workspace Panel Store

Lokasi:

```text
src/renderer/src/stores/workspace-panel-store.ts
```

Contract:

```ts
export type WorkspacePanelMode = 'artifact' | 'terminal'

interface WorkspacePanelState {
  isOpen: boolean
  activeMode: WorkspacePanelMode
  lastWidthPx: number
  lastTrigger: 'topbar' | 'reference-card' | 'library' | 'shortcut' | null
  openPanel: (mode: WorkspacePanelMode) => void
  closePanel: () => void
  setActiveMode: (mode: WorkspacePanelMode) => void
  setLastWidthPx: (width: number) => void
  resetForProject: () => void
}
```

`lastWidthPx` dapat dipersist ke settings/local Zustand persistence. State
terminal session aktif tetap terpisah dari state panel generik.

### 11.2 Artifact Store

Lokasi:

```text
src/renderer/src/stores/artifact-store.ts
```

Contract:

```ts
interface ArtifactStoreState {
  artifactsByProject: Record<string, ArtifactSummary[]>
  selectedArtifactIdByProject: Record<string, string | null>
  detailById: Record<string, ArtifactDetail>
  loadingByProject: Record<string, boolean>
  errorByProject: Record<string, string | null>

  loadArtifacts: (input: LoadArtifactsInput) => Promise<void>
  loadArtifactsForProject: (projectId: string) => Promise<void>
  selectArtifact: (input: SelectArtifactInput) => Promise<void>
  addArtifact: (artifact: ArtifactSummary) => void
  updateArtifact: (artifact: ArtifactSummary) => void
  removeArtifact: (input: RemoveArtifactInput) => void
  clearProjectCache: (projectId: string) => void
  handleSessionArchived: (input: HandleSessionArchivedInput) => void
}
```

Artifact detail di-load lazy ketika dipilih. Jangan memuat seluruh content semua
artifact saat project dibuka.

`loadArtifactsForProject()` mengikuti semantik
`chat-session-store.loadSessionsForProject()`:

- mengisi cache project tertentu;
- tidak mengganti active project;
- tidak mengganti artifact selection project lain;
- dapat dipakai Artifact Library atau expanded project UI di masa depan.

Saat `project-store.deleteProject()` berhasil, integration layer wajib
memanggil:

```ts
artifactStore.clearProjectCache(projectId)
chatSessionStore.clearProjectCache(projectId)
```

`chat-session-store` saat ini belum memiliki `clearProjectCache`; method
tersebut sebaiknya ditambahkan agar project deletion tidak meninggalkan
`sessionsByProject` stale. Ini bukan syarat khusus artifact, tetapi menjadi
penting setelah cache multi-project diperkenalkan.

### 11.3 Session dan Project Scope

- Daftar default dapat menampilkan artifact project.
- Filter `Current session` mempersempit hasil.
- Selection disimpan per project.
- Saat project berganti:
  - collapse atau reset panel bila artifact lama aktif;
  - load artifact project baru;
  - jangan membawa artifact selection lintas project.
- Saat chat session berganti dalam project yang sama:
  - panel dapat tetap terbuka;
  - daftar project tidak perlu reload penuh;
  - filter session mengikuti session aktif bila mode filter aktif.
- Saat beberapa project expanded di Sidebar:
  - metadata boleh di-prefetch per project;
  - content tetap lazy;
  - expanded project tidak otomatis menjadi active project;
  - event artifact tidak boleh memilih project hanya berdasarkan urutan
    `sessionsByProject`.
- Saat session diarsipkan:
  - artifact tidak dihapus;
  - artifact tetap muncul pada scope project;
  - filter `Current session` berpindah ke session aktif baru;
  - selected artifact dari archived session boleh tetap terbuka sampai user
    memilih artifact lain, tetapi diberi label `Archived chat`.
- Saat project dihapus:
  - bersihkan `artifactsByProject`, selection, detail yang hanya dimiliki
    project tersebut, dan notification count;
  - tutup right panel bila sedang menampilkan artifact project yang dihapus;
  - jangan menghapus file artifact di source directory secara implisit.

---

## 12. Struktur Komponen Renderer

```text
src/renderer/src/components/
├── chat/
│   ├── ChatPanel.tsx
│   ├── ChatTopBar.tsx
│   ├── ChatMessageList.tsx
│   ├── MessageItem.tsx
│   └── ArtifactReferenceCard.tsx
├── artifact/
│   ├── ArtifactLibraryView.tsx
│   ├── ArtifactLibraryToolbar.tsx
│   ├── ArtifactList.tsx
│   ├── ArtifactListItem.tsx
│   ├── ArtifactRenderer.tsx
│   ├── PatchPreview.tsx
│   └── SaveArtifactDialog.tsx
├── markdown/
│   ├── MarkdownRenderer.tsx
│   ├── RichFenceBlock.tsx
│   └── StandardCodeBlock.tsx
├── rich-preview/
│   ├── MermaidPreview.tsx
│   ├── ChartPreview.tsx
│   ├── RichPreviewShell.tsx
│   └── RichPreviewModal.tsx
├── workspace-panel/
│   ├── RightWorkspacePanel.tsx
│   ├── WorkspacePanelHeader.tsx
│   ├── ArtifactPane.tsx
│   ├── ArtifactSelector.tsx
│   ├── ArtifactPreview.tsx
│   ├── ArtifactSource.tsx
│   ├── ArtifactEmptyState.tsx
│   ├── ArtifactActionsMenu.tsx
│   └── TerminalWorkspacePane.tsx
```

`ChatPanel.tsx` tetap menjadi orchestrator tipis. Terminal selection modal dapat
tetap berada di chat feature pada tahap awal, tetapi lifecycle open/close panel
dipindahkan ke workspace panel store/hook.

`App.tsx` mengganti placeholder `activeTab === 'artifacts'` dengan
`ArtifactLibraryView`. Agar konsisten dengan chat dan terminal yang sudah
mempertahankan state ketika tab berpindah, Artifact Library sebaiknya tetap
mounted setelah pertama kali dibuka dan disembunyikan melalui class, atau store
harus menjamin filter/selection/scroll dapat direstorasi.

Hook yang disarankan:

```text
src/renderer/src/hooks/
├── artifact/
│   ├── useArtifacts.ts
│   └── useArtifactEvents.ts
└── workspace-panel/
    └── useWorkspacePanel.ts
```

---

## 13. Penggunaan shadcn/ui

Riset Context7 menggunakan library ID `/shadcn-ui/ui`.

### 13.1 Resizable

Referensi:

- <https://ui.shadcn.com/docs/components/resizable>
- Source wrapper shadcn menggunakan `ResizablePanelGroup`,
  `ResizablePanel`, dan `ResizableHandle`.

Penggunaan:

```tsx
<ResizablePanelGroup orientation="horizontal">
  <ResizablePanel id="chat-area-panel" minSize="40%">
    <ChatWorkspace />
  </ResizablePanel>

  <ResizableHandle
    withHandle
    disabled={!isWorkspacePanelOpen}
    aria-label="Resize workspace panel"
  />

  <ResizablePanel
    id="right-workspace-panel"
    ref={workspacePanelRef}
    collapsible
    collapsedSize={0}
    defaultSize={WORKSPACE_PANEL_DEFAULT_PX}
    minSize={WORKSPACE_PANEL_MIN_PX}
    maxSize={WORKSPACE_PANEL_MAX_PX}
  >
    <RightWorkspacePanel />
  </ResizablePanel>
</ResizablePanelGroup>
```

Rekomendasi ukuran:

```ts
export const WORKSPACE_PANEL_DEFAULT_PX = 480
export const WORKSPACE_PANEL_MIN_PX = 360
export const WORKSPACE_PANEL_MAX_PX = 840
```

`maxSize` statis perlu dibatasi juga berdasarkan window width. Panel tidak boleh
menyisakan chat di bawah minimum yang dapat digunakan.

Gunakan `withHandle` agar resize affordance terlihat. Existing handle hanya
berupa garis tipis sehingga discovery kurang baik.

### 13.2 Tabs

Referensi:

- <https://ui.shadcn.com/docs/components/tabs>

Gunakan controlled state:

```tsx
<Tabs
  value={activeMode}
  onValueChange={(value) => setActiveMode(value as WorkspacePanelMode)}
  className="flex h-full min-h-0 flex-col"
>
  <TabsList aria-label="Workspace panel">
    <TabsTrigger value="artifact">Artifact</TabsTrigger>
    <TabsTrigger value="terminal">Terminal</TabsTrigger>
  </TabsList>

  <TabsContent value="artifact" className="mt-0 min-h-0 flex-1">
    <ArtifactPane />
  </TabsContent>

  <TabsContent value="terminal" className="mt-0 min-h-0 flex-1">
    <TerminalWorkspacePane />
  </TabsContent>
</Tabs>
```

Gunakan Tabs untuk:

- mode panel `Artifact | Terminal`;
- mode artifact `Preview | Source`.

Jangan membuat satu tab per artifact. Jumlah artifact tidak terbatas dan tab
akan cepat overflow. Gunakan selector/list untuk memilih artifact.

### 13.3 ScrollArea

Referensi:

- <https://ui.shadcn.com/docs/components/scroll-area>

Gunakan untuk:

- body Markdown;
- source code;
- artifact list;
- patch preview.

Contoh:

```tsx
<ScrollArea className="min-h-0 flex-1">
  <div className="p-4">
    <ArtifactRenderer artifact={artifact} />
  </div>
</ScrollArea>
```

Pastikan seluruh parent chain memakai `min-h-0`; tanpa ini ScrollArea dapat
mendorong panel melebihi viewport.

### 13.4 Button dan Tooltip

Icon-only button:

```tsx
<Tooltip>
  <TooltipTrigger asChild>
    <Button type="button" variant="ghost" size="icon-sm" aria-label="Copy artifact content">
      <Copy />
    </Button>
  </TooltipTrigger>
  <TooltipContent>Copy artifact</TooltipContent>
</Tooltip>
```

Aksi header:

- Copy content;
- Save/update;
- Reveal in Finder;
- Open externally;
- More actions;
- Close panel.

Semua icon memakai `lucide-react`, bukan karakter seperti `✕`.

### 13.5 DropdownMenu

Gunakan untuk aksi sekunder:

```text
Rename
Copy relative path
Reveal in Finder
Open externally
Delete
```

`Delete` memakai destructive variant dan membuka `AlertDialog`.

### 13.6 Sheet

Referensi:

- <https://ui.shadcn.com/docs/components/sheet>

Sheet hanya digunakan saat window terlalu sempit untuk side-by-side layout.

Contoh policy:

- lebar window cukup: Resizable right panel;
- lebar window di bawah breakpoint desktop: right-side Sheet;
- jangan render panel dan Sheet secara bersamaan;
- selection dan mode tetap berasal dari store yang sama.

Karena aplikasi Electron desktop, breakpoint harus mengikuti actual content
width, bukan asumsi perangkat mobile.

### 13.7 AlertDialog

Tambahkan komponen shadcn `AlertDialog` untuk delete confirmation.

Isi dialog harus menyebut:

- judul artifact;
- apakah file akan dihapus;
- bahwa aksi tidak dapat dibatalkan bila hard delete digunakan.

### 13.8 Semantic Tokens

Gunakan:

```text
bg-background
bg-panel
bg-muted
bg-popover
text-foreground
text-muted-foreground
border-border
bg-code
text-code-foreground
border-code-border
text-destructive
```

Jangan menambah `bg-zinc-*`, `text-gray-*`, atau warna structural hardcoded.

---

## 14. Detail UX

### 14.1 ChatTopBar dan Workspace Actions

`ChatTopBar` terbaru sudah memakai shadcn `Button`, `Tooltip`, dan Lucide serta
masih menerima prop terminal-specific:

```ts
showTerminal: boolean
onToggleTerminal: () => void
```

Saat right panel digeneralisasi, ubah kontrak menjadi:

```ts
interface ChatTopBarProps {
  workspacePanelOpen: boolean
  workspacePanelMode: WorkspacePanelMode | null
  onOpenWorkspacePanel: (mode: WorkspacePanelMode) => void
  onCloseWorkspacePanel: () => void
  onMaximizeWorkspace?: () => void
}
```

Behavior:

- tombol Terminal membuka panel atau mengganti mode ke Terminal;
- tombol Artifact membuka artifact terakhir pada active project, atau
  Artifact Library bila belum ada artifact;
- status aktif mengikuti `workspacePanelMode`, bukan boolean terminal lokal;
- gunakan Lucide `Terminal`, `FileText`, `PanelRightOpen`, dan
  `PanelRightClose`;
- semua action memakai Tooltip dan `aria-label`;
- jangan menambahkan custom SVG/button style baru.

Tombol `Maximize workspace` yang saat ini disabled dapat digunakan kemudian
untuk memperluas right panel atau membuka Artifact Library penuh. Jangan
mengaktifkannya dengan dua arti berbeda. Rekomendasi:

- pada Artifact mode: buka Artifact Library full-page;
- pada Terminal mode: buka existing Terminal full-page;
- saat panel tertutup: tetap disabled atau sembunyikan.

Tombol `Download logs` tetap khusus chat/terminal. Export artifact berada di
Artifact panel/library action menu agar tidak mencampur ownership.

### 14.2 Header Panel

Layout:

```text
[Artifact | Terminal]                 [actions] [close]
```

Ketika mode Artifact:

```text
[artifact selector] [Preview | Source] [Copy] [...] [Close]
```

Ketika mode Terminal:

```text
[session selector] [New Session] [...] [Close]
```

### 14.3 Artifact Selector

Selector menampilkan:

- icon type;
- title;
- relative timestamp;
- badge type;
- indicator current session bila relevan.

Untuk jumlah kecil, dropdown cukup. Jika artifact bertambah banyak, gunakan
popover dengan searchable list pada iterasi berikutnya.

### 14.4 Artifact Library

Artifact Library menggunakan route Sidebar `Artifacts` yang sudah ada.

Layout desktop:

```text
+--------------------------+--------------------------------------+
| Search / Filters         | Artifact detail                      |
|                          |                                      |
| Artifact list            | [Preview] [Source]                   |
| - Plan A                 |                                      |
| - Review B               | Full-width document preview          |
| - Diagram C              |                                      |
+--------------------------+--------------------------------------+
```

Fitur MVP:

- list artifact active project;
- search title;
- filter type;
- filter current session/all project;
- sort updated/newest;
- select artifact;
- Preview/Source;
- Open beside chat;
- Rename, Copy, Reveal, Open externally, Delete.

Artifact Library memakai `ResizablePanelGroup` internal hanya bila detail pane
memerlukan resize. Hindari nested resize berlebihan pada tahap pertama; fixed
list width juga dapat diterima untuk MVP.

### 14.5 Empty States

Project tanpa artifact:

```text
No artifacts yet

Long documents, plans, diagrams, and patches created by the agent will
appear here.
```

Tidak ada artifact pada session filter:

```text
No artifacts in this chat
[Show all project artifacts]
```

### 14.6 Loading dan Error

- Skeleton sederhana saat list/detail dimuat.
- Error membaca file menampilkan metadata dan tombol Retry.
- File hilang menampilkan `Artifact file is missing`.
- Renderer gagal memproses Mermaid menampilkan source dan error ringkas.
- Jangan membuat seluruh panel crash karena satu artifact invalid.

### 14.7 Chat Reference Card

Response yang menghasilkan artifact menampilkan card ringkas:

```text
+------------------------------------------------+
| Plan   Authentication Implementation Plan      |
| 7 sections · Updated just now                  |
|                         [Open] [More actions]   |
+------------------------------------------------+
```

Card memiliki:

- title;
- type;
- optional summary/size;
- tombol Open;
- optional Save bila artifact masih candidate;
- tidak merender full content.

### 14.8 Manual Save

Untuk response atau code block:

1. User memilih `Save as Artifact`.
2. `SaveArtifactDialog` membuka form:
   - title;
   - type;
   - filename preview;
   - scope/session metadata read-only.
3. Main process memvalidasi dan menyimpan.
4. Panel kanan terbuka pada artifact baru.

### 14.9 Keyboard Shortcuts

Rekomendasi:

- `Ctrl/Cmd + Shift + A`: toggle Artifact panel;
- `Ctrl + \``: tetap toggle Terminal;
- `Ctrl/Cmd + T`: tetap membuat session baru sesuai Sidebar implementation;
- `Ctrl/Cmd + N`: tetap membuka create project;
- `Escape`: menutup Sheet/dialog, bukan panel persisten secara otomatis;
- shortcut harus dinonaktifkan ketika focus berada pada input tertentu bila
  dapat mengganggu typing.

Shortcut baru tidak boleh bertabrakan dengan shortcut project/session terbaru.
Shortcut terminal yang sudah ada tidak boleh berubah.

### 14.10 Focus Management

- Membuka artifact dari chat memindahkan focus ke heading panel hanya bila
  dipicu keyboard.
- Mouse click tidak perlu memaksa focus secara agresif.
- Close panel mengembalikan focus ke tombol pemicu.
- Tabs menggunakan keyboard behavior Radix.
- Resizable handle memiliki accessible label.
- Semua icon-only button memiliki `aria-label` dan Tooltip.
- Toolbar action mengikuti pola `ChatTopBar` terbaru dan tidak memakai native
  `title` sebagai satu-satunya accessible description.

---

## 15. Rich Rendering

### 15.1 Renderer Dispatch

```ts
function ArtifactRenderer({ artifact }: ArtifactRendererProps) {
  switch (artifact.type) {
    case 'markdown':
    case 'plan':
    case 'review':
      return <MarkdownArtifact content={artifact.content} />
    case 'mermaid':
      return <MermaidPreview source={artifact.content} title={artifact.title} />
    case 'chart':
      return <ChartPreview source={artifact.content} title={artifact.title} />
    case 'patch':
      return <PatchPreview content={artifact.content} />
    case 'code':
      return <CodeArtifact content={artifact.content} language={artifact.language} />
    default:
      return <PlainTextArtifact content={artifact.content} />
  }
}
```

### 15.2 Markdown

Refactor utama Markdown renderer sudah terjadi di working tree: `MarkdownResponse`
sekarang menjadi wrapper tipis di atas `components/markdown/MarkdownRenderer.tsx`
dan fenced block visual didispatch melalui `RichFenceBlock`.

Untuk Artifact System, targetnya bukan membuat refactor kedua, melainkan
menambahkan mode reuse yang aman untuk Artifact preview:

```text
components/markdown/
├── MarkdownRenderer.tsx
├── RichFenceBlock.tsx
├── StandardCodeBlock.tsx
└── markdown-components.tsx (opsional jika perlu dipisah lanjut)
```

Chat dan Artifact dapat memakai mode:

```ts
type MarkdownRenderMode = 'chat' | 'artifact'
```

Perbedaan:

- heading artifact dapat lebih besar;
- artifact memiliki document padding;
- code block artifact dapat memakai tinggi/width penuh;
- action `Save as Artifact` hanya muncul di chat candidate.

### 15.3 Mermaid

Dependency `mermaid` dan bridge theme sudah ada di working tree, begitu juga
renderer preview inline. Artifact plan cukup mereuse `MermaidPreview` yang
sudah ada dan menutup gap berikut:

- menyesuaikan prop contract Artifact (`source`, `title`);
- memastikan preview hanya render saat tab `Preview` aktif;
- memastikan fallback source/error konsisten antara chat dan Artifact;
- menambahkan coverage test integration untuk Artifact surface.

Security:

```ts
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  theme: resolvedTheme
})
```

Aturan:

- render ke ID unik;
- catch syntax error;
- sanitasi output;
- rerender saat theme berubah;
- jangan menggunakan `dangerouslySetInnerHTML` tanpa output yang dipercaya dari
  Mermaid strict mode;
- batasi ukuran diagram yang ekstrem;
- sediakan Source fallback.

Gunakan bridge theme yang sudah ada di `lib/theme/mermaid-theme.ts`.

### 15.4 Chart

Structured chart preview juga sudah ada di chat renderer melalui `ChartPreview`
dan `ChartSpecV1`. Artifact plan harus mereuse renderer ini tanpa membuat
engine chart kedua.

Aturan:

- artifact type `chart` menyimpan JSON mentah `ChartSpecV1`;
- preview artifact menggunakan `ChartPreview source={artifact.content}`;
- tab `Source` menampilkan `.chart.json` asli;
- `Save as Artifact` dari chart candidate tidak mengubah shape JSON;
- chart invalid menampilkan source + error shell yang sama seperti di chat.

### 15.5 Patch

MVP cukup:

- monospace;
- line wrapping optional;
- warna semantik addition/deletion/header;
- copy button;
- tidak menerapkan patch secara otomatis.

Apply patch adalah fitur terpisah dengan approval dan validation.

### 15.5 Source Mode

Source mode:

- read-only pada MVP;
- menggunakan `<pre>` atau code renderer;
- copy seluruh content;
- optional line numbers setelah MVP;
- tidak memodifikasi file ketika user mengetik karena belum ada editor.

---

## 16. Interaction dengan `/compact`

Artifact harus terpisah dari lifecycle context conversation.

Aturan:

- `/compact` hanya menandai conversation sebagai compacted;
- file dan row artifact tidak dihapus;
- artifact reference card pada message compacted dapat hilang dari active
  context, tetapi artifact tetap ada di project list;
- artifact content tidak otomatis dimasukkan ke prompt model;
- agent membaca artifact hanya ketika tool `readArtifact` dipanggil;
- hasil `readArtifact` tetap tunduk pada token budget/tool result trimming;
- artifact tidak boleh mengembalikan seluruh project artifact ke context secara
  otomatis.

Ini menjaga tujuan `/compact`: membebaskan context window tanpa kehilangan
deliverable persisten.

---

## 17. Interaction dengan Session Model Sync

Artifact store tidak boleh ikut mengubah selected model.

Saat session berganti:

- model sync tetap ditangani `ChatPanel`/session store;
- workspace panel boleh mempertahankan mode Artifact;
- artifact selection mengikuti project/session policy;
- event artifact harus memakai `sessionId` dari payload, bukan active session
  closure, agar response background session tidak membuka artifact pada session
  yang salah.

Jika artifact dibuat oleh session yang berjalan di background:

- tambahkan ke store;
- jangan mencuri panel/focus dari active session lain;
- tampilkan badge/notification ringan;
- auto-open hanya jika event session sama dengan active session.

### 17.1 Atomic Project dan Session Identity

Perubahan Sidebar terbaru memilih project dan session melalui dua operasi:

```ts
setActiveProject(project)
setActiveSessionId(sessionId)
```

Artifact flow tidak boleh mengandalkan timing dua update tersebut. Semua event
dan store action harus membawa pasangan identity eksplisit:

```ts
interface ArtifactScope {
  projectId: string
  sessionId: string | null
}
```

Aturan:

- event background selalu memakai `projectId` dan `sessionId` payload;
- selector active artifact memverifikasi bahwa session memang milik project;
- `loadArtifactsForProject()` tidak mengganti active scope;
- membuka artifact dari project nonaktif harus mengaktifkan project dan
  selection dalam satu orchestration action;
- hindari effect yang melihat `activeSessionId` baru tetapi `activeProject`
  lama, atau sebaliknya.

Pertimbangkan helper store/orchestrator:

```ts
openArtifactContext({
  projectId,
  sessionId,
  artifactId,
  surface: 'panel' | 'library'
})
```

### 17.2 Session Archive

Session archive tidak menghapus artifact.

Behavior:

- row artifact tetap active;
- `session_id` tetap menunjuk archived session untuk provenance;
- Artifact Library project tetap menampilkan artifact;
- filter current active session tidak menampilkannya;
- detail dapat menampilkan badge `Archived chat`;
- archive action membersihkan selection hanya jika UI secara eksplisit
  menggunakan session-only scope.

### 17.3 Project Deletion

`ProjectService.delete()` saat ini menghapus row artifact bersama data project,
tetapi tidak menghapus `.workspace` dari source project.

Behavior yang dipertahankan:

- metadata artifact di SQLite dihapus;
- renderer cache project dibersihkan;
- right panel ditutup jika menampilkan artifact project tersebut;
- file `.workspace/artifacts/*` dipertahankan;
- modal delete project harus tetap menjelaskan bahwa yang dihapus adalah data
  MyAgent, bukan source folder project;
- penghapusan file artifact hanya dilakukan oleh delete artifact eksplisit.

---

## 18. Security

### 18.1 Filesystem

- Resolve path final dan pastikan tetap berada di artifact root.
- Tolak symlink traversal.
- Jangan menerima absolute path dari renderer/model.
- Jangan overwrite file di luar artifact root.
- Batasi extension dengan allowlist.
- Gunakan atomic write.
- Mask error internal path sebelum dikirim ke model bila perlu.
- Project unregister/delete tidak boleh menghapus directory artifact secara
  recursive.

### 18.2 Content Rendering

- `react-markdown` tetap `skipHtml={true}`.
- Mermaid menggunakan `securityLevel: 'strict'`.
- Link eksternal menggunakan `rel="noopener noreferrer"`.
- Jangan menjalankan code artifact.
- Jangan render arbitrary iframe.
- Jangan mengaktifkan raw HTML plugin.

### 18.3 IPC

- Validasi semua payload.
- Validasi artifact ownership berdasarkan `projectId`.
- Renderer tidak boleh mengirim project root.
- `reveal` dan `open` hanya bekerja pada artifact yang terdaftar di DB.
- Jangan menerima path bebas pada handler reveal/open.

### 18.4 Agent Permissions

`createArtifact` adalah write operation di workspace dan perlu mengikuti
permission model agent.

Rekomendasi:

- tambahkan permission `artifacts: write` atau mapping ke filesystem write;
- Safe mode dapat mengizinkan create di `.workspace/artifacts/` karena scope
  terkontrol;
- update/delete oleh agent memerlukan policy terpisah;
- user manual save tidak membutuhkan approval agent.

---

## 19. Performance

### 19.1 Lazy Loading

- List memuat metadata saja.
- Content hanya dimuat saat artifact dipilih.
- Cache detail berdasarkan artifact ID.
- Invalidate cache setelah update/delete.

### 19.2 Rendering

- Memoize Markdown normalized content.
- Mermaid render hanya saat tab Preview aktif.
- Source tab tidak merender syntax highlighting untuk file sangat besar.
- Untuk artifact besar, pertimbangkan virtualized lines setelah MVP.

### 19.3 Database

- Index project/session + updated time.
- Pagination list bila artifact project melebihi limit.
- Jangan membaca file content dalam query list.

### 19.4 Panel

- Jangan unmount TerminalPane setiap kali berpindah tab bila itu memutus xterm
  state. Pilih salah satu:
  - keep mounted dan hide secara accessible; atau
  - pastikan TerminalPane dapat reattach ke existing PTY session.
- Ukur behavior aktual sebelum finalisasi.
- Resize event jangan ditulis ke persistent settings pada setiap pixel; debounce
  persistence.

---

## 20. Error Handling

### 20.1 Service Errors

Definisikan error domain:

```ts
type ArtifactErrorCode =
  | 'ARTIFACT_NOT_FOUND'
  | 'ARTIFACT_INVALID_INPUT'
  | 'ARTIFACT_CONTENT_TOO_LARGE'
  | 'ARTIFACT_PATH_INVALID'
  | 'ARTIFACT_FILE_MISSING'
  | 'ARTIFACT_WRITE_FAILED'
  | 'ARTIFACT_READ_FAILED'
  | 'ARTIFACT_DELETE_FAILED'
```

IPC mengubah error menjadi pesan aman. Logger menyimpan detail internal.

### 20.2 Partial Failure

| Kondisi                            | Behavior                                |
| ---------------------------------- | --------------------------------------- |
| File write gagal                   | Jangan insert row DB                    |
| DB insert gagal setelah file write | Hapus file sebagai compensating action  |
| File hilang tetapi row ada         | Tampilkan metadata + missing-file state |
| Delete file gagal                  | Jangan tandai row deleted               |
| Link source message gagal          | Artifact tetap valid, log warning       |
| Mermaid invalid                    | Tampilkan source + syntax error         |
| Panel gagal load detail            | List tetap dapat digunakan              |

---

## 21. Testing Strategy

### 21.1 Unit Test Artifact Path

Test:

- title menjadi slug aman;
- traversal `../` ditolak/dibersihkan;
- slash/backslash dihapus;
- extension mengikuti type;
- filename collision tetap unik;
- artifact root containment;
- symlink escape ditolak;
- batas panjang filename.

### 21.2 Unit Test Artifact Service

Test:

- create menulis file dan metadata;
- create membuat directory jika belum ada;
- get membaca content;
- list tidak membaca content;
- update title;
- update content menggunakan atomic write;
- delete menghapus/soft-delete dengan benar;
- ownership lintas project ditolak;
- duplicate `sourceToolCallId` idempotent;
- duplicate content hash behavior;
- compensating cleanup saat DB insert gagal;
- missing file menghasilkan domain error.

Gunakan temporary project directory, bukan fixture di working tree.

### 21.3 Unit Test Detector

Test heuristik:

- Mermaid fence menjadi candidate;
- patch fence menjadi candidate;
- long structured Markdown menjadi candidate;
- short factual answer bukan candidate;
- small code snippet bukan candidate;
- structured review menjadi candidate;
- content threshold dan false positive.

### 21.4 Tool Test

Test:

- tool mengambil project/session dari context;
- tool menolak context tanpa project;
- model tidak dapat override project path;
- result tidak mengembalikan full content;
- retry tool call mengembalikan artifact yang sama;
- invalid type/title/content ditolak.

### 21.5 IPC Test

Test:

- list/get/create/update/delete;
- malformed payload;
- unknown project;
- cross-project access;
- reveal/open hanya untuk registered artifact;
- event `artifact-created`;
- preload typing.

### 21.6 Runtime Integration Test

Mock provider:

1. model meminta `createArtifact`;
2. tool membuat artifact;
3. agent memberi final response ringkas;
4. assistant message tersimpan;
5. artifact ter-link ke assistant ID;
6. event ordering benar;
7. `stream-end` membawa artifact reference.

Tambahkan case:

- agent cancelled setelah artifact create;
- tool create gagal;
- provider mengulang tool call;
- background session menghasilkan artifact;
- response tanpa artifact tidak mengubah panel.

### 21.7 Renderer Test

Test:

- event active session membuka panel Artifact;
- background session tidak mencuri focus;
- background session dari project lain hanya memperbarui cache project asal;
- beberapa project expanded tidak mengubah active artifact scope;
- `loadArtifactsForProject` tidak mengganti active project/session;
- switch Artifact/Terminal;
- tombol ChatTopBar membuka atau mengganti workspace panel mode;
- Maximize membuka full-page view sesuai active mode;
- selected artifact load lazy;
- delete menghapus item dan memilih fallback;
- project switch membersihkan selection invalid;
- project delete membersihkan artifact/session cache project tersebut;
- project delete menutup panel bila artifact project tersebut sedang aktif;
- session archive mempertahankan artifact pada project scope;
- Artifact Library dan right panel memakai selection yang sama;
- Artifact Library state bertahan ketika berpindah ke Chat/Terminal;
- Preview/Source controlled tabs;
- empty/loading/error states;
- icon buttons memiliki accessible label;
- compacted message tidak dapat diedit tetapi artifact tetap dapat dibuka dari
  project list.

### 21.8 Manual QA

Test pada theme:

- light;
- dark;
- dim.

Window sizes:

- lebar besar;
- lebar medium;
- sempit sampai Sheet fallback;
- panel resize minimum/maksimum.

Content:

- Markdown panjang;
- tabel lebar;
- code block panjang;
- Mermaid valid;
- Mermaid invalid;
- patch;
- Unicode title;
- content mendekati batas maksimum.

Terminal regression:

- terminal shortcut tetap bekerja;
- terminal session tidak mati ketika tab berpindah;
- terminal resize tetap fit;
- multi-session selector tetap bekerja;
- project switch tidak membawa terminal lama.

Sidebar dan navigation regression:

- beberapa project dapat tetap expanded;
- expanded project nonaktif tidak menjadi active hanya karena metadata artifact
  dimuat;
- memilih artifact dari project nonaktif mengaktifkan pasangan project/session
  yang benar;
- `Cmd/Ctrl + N` tetap membuka create project;
- `Cmd/Ctrl + T` tetap membuat chat session;
- tombol Sidebar Artifacts membuka Artifact Library;
- project deletion tidak meninggalkan cache artifact/session stale.

---

## 22. Observability

Log event:

```text
artifact.create.started
artifact.create.completed
artifact.create.failed
artifact.read.failed
artifact.update.completed
artifact.delete.completed
artifact.link.completed
artifact.render.failed
```

Field minimum:

- artifact ID;
- project ID;
- session ID bila ada;
- type;
- content size;
- duration;
- source: `agent-tool`, `manual-save`, atau `fallback-parser`;
- error code.

Jangan log full artifact content.

Metric lokal yang berguna:

- artifact created per source;
- create duration;
- average content size;
- renderer failure by type;
- duplicate tool retry count;
- panel open mode frequency.

---

## 23. Rencana Implementasi Bertahap

### Phase 0 - Kontrak dan Baseline

Tujuan:

- mengunci type, lifecycle, dan ownership sebelum UI.

Task:

- [ ] Tambahkan shared Artifact types.
- [ ] Tetapkan type/extension allowlist.
- [ ] Tetapkan content/title limits.
- [ ] Dokumentasikan execution context artifact tool.
- [ ] Tambahkan migration schema.
- [ ] Tetapkan kebijakan lifecycle session archive dan project deletion.
- [ ] Tambahkan cache invalidation contract untuk multi-project store.
- [ ] Update `ISSUES.md` menjadi sedang berjalan saat implementasi dimulai.

Exit criteria:

- migration berjalan pada DB baru dan existing;
- typecheck sukses;
- tidak ada perubahan UI.

### Phase 1 - ArtifactService dan File Persistence

Task:

- [ ] Implement `artifact-path.ts`.
- [ ] Implement `ArtifactService.create`.
- [ ] Implement `list`, `get`, `update`, dan `delete`.
- [ ] Implement atomic write dan cleanup.
- [ ] Implement ownership validation.
- [ ] Implement content hash dan tool idempotency.
- [ ] Tambahkan unit tests.

Exit criteria:

- CRUD service lulus test;
- traversal dan cross-project access ditolak;
- artifact tersimpan di `.workspace/artifacts/`.

### Phase 2 - IPC dan Preload

Task:

- [ ] Buat `artifact-ipc.ts`.
- [ ] Tambahkan shared IPC contracts.
- [ ] Expose API melalui preload.
- [ ] Implement `reveal` dan `open` berdasarkan DB record.
- [ ] Tambahkan IPC tests.
- [ ] Register handler dari IPC initialization.

Exit criteria:

- renderer dapat melakukan CRUD typed;
- handler tidak berada di `ipc.ts`;
- malformed payload menghasilkan error aman.

### Phase 3 - Agent Tool

Task:

- [ ] Buat `artifact-tools.ts`.
- [ ] Tambahkan `sessionId` dan execution metadata ke tool context.
- [ ] Register `createArtifact`, `listArtifacts`, dan `readArtifact`.
- [ ] Update system prompt dengan aturan kapan membuat artifact.
- [ ] Emit `agent:artifact-created`.
- [ ] Link artifact setelah assistant message tersimpan.
- [ ] Tambahkan tool/runtime integration tests.

Exit criteria:

- agent membuat artifact tanpa menaruh content penuh di response;
- retry tidak menduplikasi artifact;
- chat menerima response ringkas.

### Phase 4 - Right Workspace Panel Refactor

Task:

- [ ] Buat `workspace-panel-store`.
- [ ] Generalisasi `terminal-area-panel` menjadi `right-workspace-panel`.
- [ ] Ekstrak terminal header/lifecycle dari `ChatPanel`.
- [ ] Tambahkan controlled Tabs Artifact/Terminal.
- [ ] Generalisasi prop `ChatTopBar` dari terminal-specific ke workspace panel.
- [ ] Integrasikan action topbar dengan shadcn Button/Tooltip dan Lucide yang
      sudah digunakan.
- [ ] Tetapkan behavior tombol `Maximize workspace` per active mode.
- [ ] Gunakan `ResizableHandle withHandle`.
- [ ] Persist/debounce last panel width.
- [ ] Pastikan TerminalPane tidak kehilangan session.

Exit criteria:

- terminal behavior tidak regresi;
- panel dapat beralih mode;
- `ChatPanel` menjadi lebih tipis.

### Phase 5 - Artifact Pane

Task:

- [ ] Buat `artifact-store`.
- [ ] Ikuti pola cache `artifactsByProject` seperti `sessionsByProject`.
- [ ] Tambahkan `loadArtifactsForProject` tanpa mengganti active project.
- [ ] Tambahkan invalidation saat project dihapus dan session diarsipkan.
- [ ] Implement list dan lazy detail loading.
- [ ] Ganti placeholder `App.tsx` dengan `ArtifactLibraryView`.
- [ ] Implement Artifact Library full-page.
- [ ] Buat selector artifact.
- [ ] Buat Preview/Source tabs.
- [ ] Tambahkan Copy, Reveal, Open, Rename, Delete.
- [ ] Tambahkan empty/loading/error states.
- [ ] Tambahkan AlertDialog untuk delete.
- [ ] Gunakan semantic tokens dan Tooltip.

Exit criteria:

- user dapat mengelola artifact dari panel dan Artifact Library;
- state benar saat project/session berganti;
- multi-project cache tidak menyebabkan selection bocor;
- accessibility dasar lulus.

### Phase 6 - Chat Integration dan Manual Save

Task:

- [ ] Tambahkan `ArtifactReferenceCard`.
- [ ] Hubungkan event agent ke reference card/panel.
- [ ] Implement artifact detector heuristik.
- [ ] Tambahkan Save as Artifact pada message/code block kandidat.
- [ ] Buat `SaveArtifactDialog`.
- [ ] Pastikan compacted message tidak dapat diedit tetapi artifact persisten
      tetap dapat diakses.

Exit criteria:

- chat utama tetap ringkas;
- artifact dapat dibuka dari reference card;
- heuristic tidak auto-save.

### Phase 7 - Rich Renderer

Task:

- [ ] Reuse shared `MarkdownRenderer` untuk Artifact markdown/plan/review.
- [ ] Reuse `MermaidPreview` untuk artifact type `mermaid`.
- [ ] Reuse `ChartPreview` untuk artifact type `chart`.
- [ ] Tambahkan Patch preview.
- [ ] Pastikan preview hanya aktif saat tab `Preview` terbuka.
- [ ] Tambahkan graceful source fallback.
- [ ] Tambahkan integration test untuk Mermaid/Chart pada Artifact surface.
- [ ] Test content besar dan invalid.

Exit criteria:

- Markdown/Mermaid/chart/patch dapat dilihat aman;
- invalid content tidak membuat panel crash.

### Phase 8 - Responsive dan Polish

Task:

- [ ] Tambahkan Sheet fallback untuk window sempit.
- [ ] Tambahkan keyboard shortcuts.
- [ ] Finalisasi focus management.
- [ ] Test light/dark/dim.
- [ ] Optimasi lazy render dan large content.
- [ ] Update PRD/ISSUES setelah selesai.

Exit criteria:

- side-by-side usable pada desktop;
- Sheet usable pada width sempit;
- terminal dan chat tidak regresi.

---

## 24. Urutan Commit yang Disarankan

1. `feat: add artifact persistence service`
2. `feat: expose artifact IPC operations`
3. `feat: add artifact tools to agent runtime`
4. `refactor: generalize right workspace panel`
5. `feat: add artifact workspace viewer`
6. `feat: add artifact references to chat`
7. `feat: render mermaid and patch artifacts`
8. `test: cover artifact runtime workflows`
9. `docs: complete artifact system roadmap`

Setiap commit:

- menggunakan Bahasa Inggris profesional;
- tidak menyertakan footer AI;
- tidak memasukkan `ISSUES.md` ke git;
- menjalankan test relevan, typecheck, dan build;
- tidak mencampur refactor besar dengan behavior baru bila dapat dipisahkan.

---

## 25. Acceptance Criteria

### Persistence

- [ ] Agent dapat membuat artifact tanpa menentukan filesystem path.
- [ ] File disimpan di `.workspace/artifacts/`.
- [ ] Metadata tersimpan di SQLite.
- [ ] Duplicate tool retry tidak membuat file kedua.
- [ ] Artifact tetap ada setelah `/compact`.

### UI

- [ ] Chat dan artifact dapat terlihat berdampingan.
- [ ] Sidebar Artifacts membuka Artifact Library full-page.
- [ ] Library dan right panel memakai store/selection yang konsisten.
- [ ] Panel dapat di-resize dan di-collapse.
- [ ] Terminal dan Artifact dapat berganti dalam panel yang sama.
- [ ] Artifact memiliki Preview dan Source.
- [ ] List, select, rename, copy, reveal, open, dan delete berfungsi.
- [ ] Chat hanya menampilkan reference card untuk artifact agent.
- [ ] Window sempit menggunakan Sheet fallback.

### Rendering

- [ ] Markdown dirender dengan GFM.
- [ ] Mermaid valid dirender sesuai theme.
- [ ] Mermaid invalid memiliki source fallback.
- [ ] Patch dan code dapat dibaca/disalin.
- [ ] Raw HTML/script tidak dieksekusi.

### Reliability

- [ ] Cross-project access ditolak.
- [ ] Path traversal ditolak.
- [ ] Partial file/DB failure tidak meninggalkan state inkonsisten.
- [ ] Background session tidak mengambil alih panel active session.
- [ ] Multi-project expanded Sidebar tidak mencampur artifact antarproject.
- [ ] Project deletion membersihkan cache dan metadata tanpa menghapus file
      source project.
- [ ] Session archive mempertahankan artifact dan provenance.
- [ ] Terminal lifecycle dan shortcut tidak regresi.
- [ ] `/compact` dan session model sync tetap lulus test.

### Verification

- [ ] `bun run typecheck`
- [ ] `bun run test:run`
- [ ] `bun run build`
- [ ] Manual QA light/dark/dim
- [ ] Manual QA resize dan narrow-window Sheet
- [ ] Manual QA artifact creation dari agent
- [ ] Manual QA manual Save as Artifact
- [ ] Manual QA compact lalu reopen artifact

---

## 26. Risiko dan Mitigasi

### Risiko 1: ChatPanel Semakin Besar

Mitigasi:

- ekstrak workspace panel store/hook/component;
- jangan menambah artifact lifecycle langsung ke `ChatPanel`;
- pertahankan `ChatPanel` sebagai orchestrator.

### Risiko 2: Tool Menghasilkan Artifact Terlalu Sering

Mitigasi:

- system prompt dengan kriteria ketat;
- observability source/type;
- tool result ringkas;
- heuristik tidak auto-save.

### Risiko 3: Duplikasi pada Retry

Mitigasi:

- unique `source_tool_call_id`;
- content hash;
- service create idempotent.

### Risiko 4: Terminal State Hilang Saat Tab Switch

Mitigasi:

- pertahankan component mounted atau reattach PTY;
- regression test xterm/session;
- jangan kill session saat panel mode berubah.

### Risiko 5: DB dan File Tidak Sinkron

Mitigasi:

- atomic file write;
- DB transaction;
- compensating cleanup;
- missing-file state;
- optional reconciliation command setelah MVP.

### Risiko 6: Artifact Membebani Context

Mitigasi:

- jangan auto-inject content ke conversation;
- tool list hanya metadata;
- read content on-demand;
- trim tool result berdasarkan token budget.

### Risiko 7: Renderer Konten Tidak Aman

Mitigasi:

- skip raw HTML;
- strict Mermaid security;
- no iframe/script;
- no automatic code execution.

### Risiko 8: Layout Tidak Nyaman pada Window Kecil

Mitigasi:

- dynamic max width;
- Sheet fallback;
- minimum chat width;
- manual QA pada beberapa ukuran window.

---

## 27. Open Decisions Sebelum Implementasi

Keputusan berikut harus dikunci pada Phase 0:

1. Apakah delete artifact individual memakai soft delete atau hard delete?
2. Apakah artifact default list scoped ke project atau current session?
3. Apakah panel auto-open untuk semua artifact agent atau hanya active session?
4. Apakah `code` menjadi type generik atau mengikuti language-specific type?
5. Apakah update content read-only pada MVP atau editor sederhana disertakan?
6. Berapa content size limit final?
7. Apakah `createArtifact` diizinkan pada Safe mode tanpa approval?
8. Apakah panel width disimpan global, per project, atau per window?
9. Apakah XML/marker fallback diperlukan pada MVP berdasarkan provider yang
   benar-benar dipakai?
10. Apakah Artifact Library tetap mounted seperti Chat/Terminal atau state
    direstorasi sepenuhnya dari store?
11. Apakah tombol `Maximize workspace` membuka full-page view active mode?

Rekomendasi default:

- hard delete artifact individual dengan confirmation untuk MVP, soft delete
  setelah trash UI ada;
- project deletion hanya menghapus metadata/cache dan mempertahankan file;
- list project dengan filter current session;
- auto-open hanya untuk artifact dari active session;
- `code` generik dengan field `language`;
- preview/source read-only;
- limit content 2 MB;
- allow create pada scoped artifact directory;
- width global per app;
- tunda XML fallback sampai ada evidence provider membutuhkannya;
- Artifact Library tetap mounted setelah pertama kali dibuka;
- tombol Maximize membuka Artifact Library atau Terminal full-page sesuai mode.

---

## 28. Definition of Done

Phase 3A dianggap selesai ketika:

1. Artifact dapat dibuat oleh agent dan user.
2. Artifact tersimpan aman sebagai file dan metadata.
3. Artifact dapat dibuka kembali setelah restart aplikasi.
4. Chat hanya menyimpan response ringkas/reference, bukan menduplikasi dokumen.
5. Artifact Library full-page dan contextual right panel menggunakan data yang
   konsisten.
6. Panel kanan mendukung Artifact dan Terminal tanpa regresi.
7. Markdown, Mermaid, patch, code, dan text memiliki renderer/fallback.
8. Artifact tidak hilang atau masuk kembali ke context setelah `/compact` atau
   session archive.
9. Session/project switching tidak salah memilih atau membuka artifact.
10. Project deletion tidak menghapus file source project secara implisit.
11. Semua test, typecheck, dan build sukses.
12. `PRD.md` dan `ISSUES.md` diperbarui sesuai status aktual.

---

## 29. Referensi

### Repository

- `PRD.md`, bagian 14: Artifact System
- `PRD.md`, Phase 3A: Artifact & Rich Renderer
- `ISSUES.md`, ISSUE-040
- `src/main/db.ts`
- `src/main/agent/agent-runtime.ts`
- `src/main/tools/tool-registry.ts`
- `src/renderer/src/components/chat/ChatPanel.tsx`
- `src/renderer/src/components/MarkdownResponse.tsx`
- `src/renderer/src/components/ui/resizable.tsx`
- `src/renderer/src/components/ui/tabs.tsx`
- `src/renderer/src/components/ui/scroll-area.tsx`

### shadcn/ui via Context7

- Library ID: `/shadcn-ui/ui`
- Resizable: <https://ui.shadcn.com/docs/components/resizable>
- Tabs: <https://ui.shadcn.com/docs/components/tabs>
- Scroll Area: <https://ui.shadcn.com/docs/components/scroll-area>
- Tooltip: <https://ui.shadcn.com/docs/components/tooltip>
- Dropdown Menu: <https://ui.shadcn.com/docs/components/dropdown-menu>
- Sheet: <https://ui.shadcn.com/docs/components/sheet>
- Button: <https://ui.shadcn.com/docs/components/button>

---

## 30. Keputusan Akhir yang Direkomendasikan

Implementasi dimulai dari persistence dan kontrak, bukan dari panel visual.

Urutan arsitektur final:

```text
ArtifactService
    ↓
Typed IPC + Agent Tool
    ↓
Runtime event and message linking
    ↓
Right Workspace Panel
    ↓
Artifact list/detail UI
    ↓
Chat references and manual save
    ↓
Mermaid/rich rendering
    ↓
Responsive polish
```

Gunakan satu right workspace panel, `createArtifact` sebagai jalur utama,
heuristik sebagai tawaran manual, dan parser marker hanya bila ada kebutuhan
provider yang terbukti. Desain ini paling sesuai dengan arsitektur MyAgent saat
ini, menjaga `/compact` tetap efektif, dan mencegah Phase 3A menambah kembali
kompleksitas ke `ipc.ts` atau `ChatPanel.tsx`.
