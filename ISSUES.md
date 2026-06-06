# ISSUES — MyAgent Development Tracking (Local Reference Only)

> Dokumen ini adalah referensi lokal untuk tracking issue dan investigasi teknis yang sedang berjalan. Rencana jangka panjang, spesifikasi fitur, dan status fase pengembangan telah dicatat secara terpusat di [PRD.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/PRD.md) dan [AGENTS.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/AGENTS.md).

---

## Roadmap Refactor & Stabilization

**Prioritas pengerjaan yang direkomendasikan:**

1. **Security quick wins**
   - `ISSUE-034`: Hapus TLS bypass global.
   - `ISSUE-037`: Hapus legacy `src/main/tools.ts`.
   - `ISSUE-035`: Amankan `searchCode` dari command injection.
   - `ISSUE-036`: Amankan sandbox filesystem dari symlink escape.
2. **IPC modularization**
   - `ISSUE-038`: Pecah `src/main/ipc.ts` menjadi router tipis dan modul handler per domain.
3. **Service layer & agent runtime extraction**
   - Pindahkan query SQLite dari IPC ke `src/main/services/`.
   - Pindahkan ReAct loop dari `agent:execute` ke `src/main/agent/agent-runtime.ts`.
4. **Performance**
   - `ISSUE-039`: Ubah logger menjadi async/non-blocking.
5. **Artifact system**
   - `ISSUE-040`: Implementasi artifact dilakukan setelah minimal IPC split atau agent runtime extraction, agar parser stream artifact tidak memperbesar `ipc.ts` lagi.

**Milestone praktis:**

- **Milestone A — Security & Cleanup:** `ISSUE-034`, `ISSUE-037`, `ISSUE-035`, `ISSUE-036`.
- **Milestone B — IPC Modularization:** folder `src/main/ipc/`, handler per domain, `src/main/ipc.ts` sebagai entry point tipis.
- **Milestone C — Service Layer:** `project-service.ts`, `conversation-service.ts`, `session-service.ts`, `settings-service.ts`, `model-service.ts`.
- **Milestone D — Agent Runtime:** `agent-runtime.ts`, `system-prompt.ts`, `tool-runner.ts`, `approval-manager.ts`, `token-estimator.ts`.
- **Milestone E — Logger Async:** hilangkan synchronous log writes dari hot path agent loop.

**Definition of Done refactor besar:**

- [ ] `src/main/ipc.ts` hanya menjadi entry point registration.
- [ ] Tidak ada file IPC domain yang terlalu besar tanpa alasan.
- [ ] Query SQLite utama pindah ke service layer.
- [ ] Agent loop utama pindah ke `src/main/agent/agent-runtime.ts`.
- [ ] System prompt, token estimation, approval, dan tool execution terpisah.
- [ ] Legacy `src/main/tools.ts` dihapus.
- [ ] Tidak ada TLS bypass global.
- [ ] `searchCode` tidak memakai shell string raw.
- [ ] Filesystem sandbox aman terhadap symlink.
- [ ] Logger tidak lagi memakai synchronous write di hot path.
- [ ] `bun run typecheck` berhasil.
- [ ] `bun run lint` berhasil.
- [ ] `bun run build` berhasil.

---

## ISSUE-040: Fitur Fase 3A - Implementasi Sistem Artifact & Rich Renderer

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
Berdasarkan Product Requirements Document (PRD) versi 2.3.0, salah satu pilar filosofi MyAgent adalah **"Artifact-First"**. Sistem saat ini belum memiliki kemampuan untuk mengekstrak, mengidentifikasi, menyimpan, dan merender dokumen (Markdown/Mermaid) yang dikirimkan oleh agen di luar gelembung obrolan (chat bubbles) standar. Schema database untuk artifacts sudah dirancang di migrasi lama tetapi logika bisnis dan antarmuka penggunanya masih kosong.

**Detail Teknis & Berkas Terdampak:**
- **`src/main/services/artifact-service.ts` / `src/main/ipc.ts`**: Perlu dibuat layanan baru untuk mengelola operasi CRUD berkas artifact di folder proyek `.workspace/artifacts/` dan tabel `artifacts` di SQLite.
- **`src/main/ipc.ts` (Agent loop)**: Harus ditambahkan middleware pemrosesan stream respons yang dapat memilah tag khusus bergaya XML (contoh: `<artifact id="..." title="..." type="...">...</artifact>`) secara real-time saat streaming berjalan.
- **`src/renderer/src/App.tsx` & `src/renderer/src/components/chat/ChatPanel.tsx`**: Modifikasi antarmuka visual agar mendukung panel layar terpisah (split-screen layout) menggunakan `react-resizable-panels` ketika ada artifact yang aktif/terbuka.
- **`src/renderer/src/components/MarkdownResponse.tsx`**: Integrasikan `mermaid.js` untuk merender diagram Mermaid secara dinamis dengan penanganan kesalahan sintaksis yang aman dan pewarnaan tema CSS yang sesuai.

**Rencana Solusi:**
1. Desain spesifikasi tag ekstraksi agen dan ajarkan agen di system prompt untuk mengemas dokumen penting menggunakan tag `<artifact>`.
2. Implementasikan `ArtifactService` di main process untuk mengelola database dan sistem penyimpanan lokal `.workspace/artifacts/`.
3. Tambahkan parser regex/state-machine pada stream IPC main-to-renderer untuk mendeteksi tag pembuka dan penutup artifact secara real-time.
4. Buat komponen `ArtifactViewer` pada frontend yang dinamis merender Markdown dan diagram Mermaid menggunakan `mermaid.js`.

---

## ISSUE-039: Optimasi Performa - Perekaman Log Asinkron di logger.ts

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
File logger saat ini ([logger.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/logger.ts)) menggunakan operasi I/O sinkron `appendFileSync` secara intensif untuk menulis setiap entri log ke berkas log. Selama loop agen yang intensif (ketika ada banyak panggilan API LLM, tool executions, dan stream chunking), I/O sinkron ini memblokir Node.js *event loop* di main process. Hal ini dapat menyebabkan lag parah pada antarmuka pengguna (UI) Electron karena main process tidak dapat memproses antrean pesan IPC secara tepat waktu.

**Detail Teknis & Berkas Terdampak:**
- **`src/main/logger.ts`**: Penggunaan `appendFileSync` di seluruh fungsi perekaman log (`logAgentRequest`, `logToolCall`, `logToolResult`, dll.).
- **`src/main/ipc.ts`**: Menjadi bottleneck sekunder karena memanggil logger secara sinkron di tengah loop eksekusi agen.

**Rencana Solusi:**
1. Ganti seluruh pemanggilan `appendFileSync` dengan versi asinkron (`fs.promises.appendFile` atau stream penulisan writable stream menggunakan `fs.createWriteStream`).
2. Alternatif terbaik: Integrasikan modul logging terstruktur yang didesain khusus untuk Electron seperti `electron-log` atau `pino` yang menangani I/O asinkron secara aman, mendukung rotasi log (log rotation) untuk mencegah penumpukan ukuran file log di disk, dan filter level log (debug, info, warn, error).

---

## ISSUE-038: Refaktorisasi Arsitektur - Pemecahan Berkas Monolitik ipc.ts

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
Berkas [ipc.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/ipc.ts) saat ini berukuran besar dan memuat terlalu banyak tanggung jawab (*God File*): pendaftaran handler IPC untuk berbagai domain, query SQLite langsung, orkestrasi *agentic loop* ReAct, approval terminal, token estimation, provider-specific handling, dan streaming event ke renderer. Kondisi ini membuat maintenance sulit, testing terisolasi hampir tidak praktis, dan risiko regresi meningkat setiap kali menambah fitur baru seperti artifact streaming.

**Tujuan:**
Mengubah `src/main/ipc.ts` menjadi router tipis yang hanya menginisialisasi modul IPC. Domain logic, query database, agent runtime, token estimation, approval flow, dan helper provider-specific dipindahkan ke modul yang lebih kecil, jelas ownership-nya, dan mudah diuji.

**Prinsip Refactor:**
- Tidak mengubah behavior aplikasi pada tahap awal.
- IPC channel name tidak boleh berubah agar preload/renderer tetap kompatibel.
- Kontrak IPC tetap bersumber dari `packages/shared/src/types/ipc.d.ts`.
- Setiap extraction harus kecil, bisa di-review, dan diverifikasi dengan `bun run typecheck` serta `bun run build`.
- Hindari memindahkan semua logic sekaligus; lakukan per-domain dan per-layer.

**Target Struktur Baru:**

```txt
src/main/
├── ipc.ts                       # Thin entry point only
├── ipc/
│   ├── index.ts                 # registerAllIpcHandlers()
│   ├── project-ipc.ts
│   ├── conversation-ipc.ts
│   ├── session-ipc.ts
│   ├── settings-ipc.ts
│   ├── model-ipc.ts
│   ├── terminal-ipc.ts
│   ├── agent-ipc.ts
│   └── tool-ipc.ts              # optional, jika ada handler khusus tool
├── agent/
│   ├── agent-runtime.ts         # ReAct loop orchestration
│   ├── agent-types.ts
│   ├── system-prompt.ts
│   ├── token-estimator.ts
│   ├── approval-manager.ts
│   ├── tool-runner.ts
│   └── stream-events.ts
├── services/
│   ├── project-service.ts
│   ├── conversation-service.ts
│   ├── session-service.ts
│   ├── settings-service.ts
│   ├── model-service.ts
│   └── agent-log-service.ts     # optional wrapper around logger
└── db/
    └── repositories/            # optional jika service mulai terlalu besar
        ├── project-repository.ts
        ├── conversation-repository.ts
        └── settings-repository.ts
```

**Rencana Solusi Bertahap:**

### Tahap 1 — Baseline & Safety Net

- [ ] Jalankan baseline check:
  - `bun run typecheck`
  - `bun run build`
- [ ] Catat daftar IPC channel yang saat ini didaftarkan di `src/main/ipc.ts`.
- [ ] Pastikan working tree bersih atau perubahan lokal sudah dipahami sebelum extraction.

**Acceptance Criteria:**
- Build berhasil sebelum refactor dimulai.
- Daftar IPC channel terdokumentasi di notes issue atau commit notes.

### Tahap 2 — Jadikan `ipc.ts` sebagai Router Tipis

- [ ] Buat folder `src/main/ipc/`.
- [ ] Buat `src/main/ipc/index.ts` dengan fungsi `registerAllIpcHandlers()` atau `registerIpcHandlers(deps)`.
- [ ] Pindahkan proses registration handler ke modul domain secara bertahap.
- [ ] `src/main/ipc.ts` hanya mengimpor dan memanggil registration function.

Contoh target:

```ts
// src/main/ipc.ts
import { registerAllIpcHandlers } from './ipc'

export function registerIpcHandlers() {
  registerAllIpcHandlers()
}
```

Jika butuh dependency injection:

```ts
// src/main/ipc.ts
import { registerAllIpcHandlers } from './ipc'

export function registerIpcHandlers() {
  registerAllIpcHandlers({
    db,
    mainWindow,
    toolRegistry
  })
}
```

**Acceptance Criteria:**
- Semua IPC channel lama tetap tersedia.
- Tidak ada perubahan kontrak preload/renderer.
- `bun run typecheck` dan `bun run build` berhasil.

### Tahap 3 — Pecah IPC Handler Berdasarkan Domain

- [ ] Pindahkan handler project ke `src/main/ipc/project-ipc.ts`.
- [ ] Pindahkan handler conversation/session ke:
  - `conversation-ipc.ts`
  - `session-ipc.ts`
- [ ] Pindahkan handler settings/API key/custom model ke:
  - `settings-ipc.ts`
  - `model-ipc.ts`
- [ ] Pindahkan handler terminal ke `terminal-ipc.ts`.
- [ ] Pindahkan handler agent execution ke `agent-ipc.ts`, tapi agent loop belum perlu diekstrak penuh pada tahap ini.

Contoh pola file:

```ts
// src/main/ipc/project-ipc.ts
import { ipcMain } from 'electron'

export function registerProjectIpcHandlers() {
  ipcMain.handle('project:list', async () => {
    // existing logic
  })

  ipcMain.handle('project:create', async (_, payload) => {
    // existing logic
  })
}
```

**Acceptance Criteria:**
- `src/main/ipc.ts` tidak lagi berisi semua `ipcMain.handle`.
- Setiap file IPC domain memiliki satu fungsi registration.
- Channel names tetap sama.
- Build berhasil.

### Tahap 4 — Ekstrak Database Logic ke Service Layer

- [ ] Buat folder `src/main/services/`.
- [ ] Pindahkan query SQLite dari IPC handler ke service domain:
  - `project-service.ts`
  - `conversation-service.ts`
  - `session-service.ts`
  - `settings-service.ts`
  - `model-service.ts`
- [ ] IPC handler hanya validasi payload, panggil service, lalu return response.
- [ ] Gunakan prepared statements dan transaction sesuai pola di `AGENTS.md`.

Contoh target:

```ts
// ipc/project-ipc.ts
ipcMain.handle('project:create', async (_, payload) => {
  const project = projectService.createProject(payload)
  return { success: true, data: project }
})
```

```ts
// services/project-service.ts
export function createProject(payload: CreateProjectInput) {
  // SQLite logic here
}
```

**Acceptance Criteria:**
- Query SQL langsung di file IPC berkurang signifikan.
- Business logic bisa dites tanpa Electron IPC.
- Build berhasil.

### Tahap 5 — Ekstrak Agent Runtime dari `agent:execute`

- [ ] Buat `src/main/agent/agent-runtime.ts`.
- [ ] Pindahkan loop ReAct utama dari handler `agent:execute`.
- [ ] Buat interface dependency agar runtime tidak tergantung langsung pada `ipcMain`.
- [ ] Agent runtime mengirim event melalui callback, bukan langsung ke renderer.

Contoh target interface:

```ts
export interface AgentRuntimeEvents {
  onToken?: (token: string) => void
  onToolCall?: (event: ToolCallEvent) => void
  onToolResult?: (event: ToolResultEvent) => void
  onError?: (error: Error) => void
  onDone?: (result: AgentRunResult) => void
}

export interface AgentRuntimeInput {
  projectId: string
  conversationId: string
  message: string
  provider: string
  model: string
}

export class AgentRuntime {
  async run(input: AgentRuntimeInput, events: AgentRuntimeEvents) {
    // existing ReAct loop
  }
}
```

`agent-ipc.ts` menjadi adapter:

```ts
ipcMain.handle('agent:execute', async (event, payload) => {
  return agentRuntime.run(payload, {
    onToken: (token) => event.sender.send('agent:token', token),
    onToolCall: (toolCall) => event.sender.send('agent:tool-call', toolCall),
    onToolResult: (toolResult) => event.sender.send('agent:tool-result', toolResult)
  })
})
```

**Acceptance Criteria:**
- `agent-ipc.ts` hanya berperan sebagai IPC adapter.
- ReAct loop berada di `agent-runtime.ts`.
- Runtime bisa diuji dengan mock provider dan mock tool registry.
- Build berhasil.

### Tahap 6 — Ekstrak Helper Agent

- [ ] Pindahkan system prompt builder ke `src/main/agent/system-prompt.ts`.
- [ ] Pindahkan token estimation ke `src/main/agent/token-estimator.ts`.
- [ ] Pindahkan terminal approval flow ke `src/main/agent/approval-manager.ts`.
- [ ] Pindahkan eksekusi tool ke `src/main/agent/tool-runner.ts`.
- [ ] Pindahkan event streaming type/helper ke `src/main/agent/stream-events.ts`.

**Acceptance Criteria:**
- `agent-runtime.ts` tidak menjadi god file baru.
- Helper punya tanggung jawab jelas.
- Provider-specific logic AgentRouter tetap menjaga sanitasi outbound saja.
- Build berhasil.

### Tahap 7 — Test Coverage Minimum

- [ ] Tambahkan test untuk `system-prompt.ts`.
- [ ] Tambahkan test untuk `token-estimator.ts`.
- [ ] Tambahkan test untuk `approval-manager.ts`.
- [ ] Tambahkan test untuk `tool-runner.ts` dengan mock tool registry.
- [ ] Tambahkan smoke test untuk `AgentRuntime` dengan mock provider.

**Acceptance Criteria:**
- Logic agent utama bisa dites tanpa menjalankan Electron.
- Regression test tersedia untuk flow tool call dan terminal approval.

### Tahap 8 — Cleanup

- [ ] Hapus helper duplicate yang tertinggal di `ipc.ts`.
- [ ] Pastikan tidak ada circular import.
- [ ] Audit import lama.
- [ ] Jalankan:
  - `bun run typecheck`
  - `bun run lint`
  - `bun run build`
- [ ] Update `ISSUES.md` status dan catatan implementasi.

**Acceptance Criteria:**
- `src/main/ipc.ts` menjadi entry point tipis.
- Tidak ada file baru yang terlalu besar tanpa alasan.
- Semua checks berhasil.

**Commit Plan:**
1. `refactor: split ipc handler registration`
2. `refactor: move project ipc handlers`
3. `refactor: move session and settings ipc handlers`
4. `refactor: extract ipc database services`
5. `refactor: extract agent runtime`
6. `refactor: isolate agent prompt and tool helpers`
7. `test: add coverage for agent runtime helpers`

**Catatan untuk ISSUE-040:**
Artifact system sebaiknya dikerjakan setelah minimal Tahap 3 atau Tahap 5. Artifact streaming perlu masuk ke agent loop; jika agent loop masih tertanam di `ipc.ts`, implementasinya akan memperbesar file dan meningkatkan risiko regresi.

---

## ISSUE-037: Pembersihan Kode - Penghapusan Berkas Legacy src/main/tools.ts

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
Terdapat file redundan [tools.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools.ts) yang berada berdampingan dengan direktori baru [tools/](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools/). File `tools.ts` ini berisi deklarasi lama menggunakan pustaka `@google/genai` dengan deskripsi berbahasa Indonesia dan penanganan bertipe switch-case tradisional. Sejak diimplementasikannya `tool-registry.ts` dan pemisahan file tool di bawah folder `tools/` (dengan deskripsi Bahasa Inggris), file `tools.ts` ini menjadi redundan, mati (*dead code*), namun terkadang masih tidak sengaja terimpor oleh komponen lain.

**Detail Teknis & Berkas Terdampak:**
- **`src/main/tools.ts`**: Harus dihapus sepenuhnya.
- **`src/main/index.ts` / `src/main/ipc.ts`**: Pastikan tidak ada berkas di main process yang mengimpor dari `src/main/tools.ts`, melainkan menggunakan registry di `src/main/tools/tool-registry.ts`.

**Rencana Solusi:**
1. Lakukan audit impor di seluruh berkas untuk memastikan tidak ada referensi aktif ke `src/main/tools.ts`.
2. Hapus berkas `src/main/tools.ts` dari direktori fisik.
3. Bersihkan sisa konfigurasi di git dan pastikan tidak ada efek samping pada build aplikasi.

---

## ISSUE-036: Sandbox Filesystem - Kerentanan Sandbox Escape melalui Symbolic Links

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
Fungsi `resolveSafePath` di file [filesystem-tools.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools/filesystem-tools.ts#L58-L68) bertugas memastikan agen tidak mengakses file di luar direktori proyek (sandbox escape protection). Namun, fungsi ini hanya mengandalkan `path.resolve` dan pencocokan string awalan proyek. Jika agen (atau penyerang) membuat *symbolic link* di dalam direktori proyek yang mengarah ke file penting di luar folder proyek (seperti `/etc/passwd` atau kunci SSH), `path.resolve` tidak menyelesaikan path fisik aslinya. Agen dapat menggunakan tool `readFile` untuk melewati batasan proyek.

**Detail Teknis & Berkas Terdampak:**
- **`src/main/tools/filesystem-tools.ts`**: Fungsi `resolveSafePath` perlu diperbaiki.
- **`src/main/tools.ts` (jika belum dihapus)**: Memiliki fungsi replika yang juga rentan terhadap celah yang sama.

**Rencana Solusi:**
1. Perbarui `resolveSafePath` untuk memanggil `fs.realpathSync` pada path yang telah di-resolve serta pada direktori root proyek.
2. Bandingkan path fisik asli hasil resolusi `realpathSync` tersebut untuk mendeteksi secara akurat apakah berkas berada di luar direktori root proyek, terlepas dari keberadaan symlink.
3. Tulis unit test untuk memastikan upaya pembacaan symlink keluar dari workspace diblokir dengan aman.

---

## ISSUE-035: Keamanan Eksekusi Shell - Potensi Command Injection pada searchCode

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
Fungsi `handleSearchCode` di [filesystem-tools.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools/filesystem-tools.ts#L126-L178) menggunakan `execSync` untuk memanggil utilitas `grep` melalui shell sistem. Meskipun parameter `pattern` disanitasi menggunakan `'` -> `'\''`, parameter path direktori (`safePath`) dibungkus dalam kutip ganda (`"${safePath}"`). Jika agen atau pengguna membuat nama folder proyek atau subfolder yang mengandung karakter khusus seperti kutip ganda, dollar `$`, atau backticks (contoh: `myfolder" && rm -rf / && "`), sistem shell akan mengevaluasi string tersebut dan mengeksekusi kode berbahaya (command injection).

**Detail Teknis & Berkas Terdampak:**
- **`src/main/tools/filesystem-tools.ts`**: Penanganan fungsi `handleSearchCode`.
- **`src/main/tools.ts` (jika belum dihapus)**: Memiliki implementasi switch-case serupa yang juga rentan terhadap celah yang sama.

**Rencana Solusi:**
1. Migrasikan pemanggilan shell `execSync` ke `execFileSync` atau `spawnSync` yang melewatkan parameter argumen sebagai array aman, sehingga sistem operasi tidak mengevaluasi karakter shell secara sepihak.
2. Alternatif yang lebih aman: Gunakan pencarian berbasis pustaka Node.js murni (seperti mencocokkan pola menggunakan pembacaan file bertahap via `fs`) untuk meniadakan ketergantungan pada biner shell sistem (`grep`).
3. Tambahkan unit test keamanan dengan nama direktori dan pola bermasalah guna memastikan sistem menolak injeksi.

---

## ISSUE-034: Keamanan TLS - Penonaktifan Verifikasi SSL Global

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
Di file [web-tools.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools/web-tools.ts#L24), terdapat pengaturan global:
```typescript
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
```
Pengaturan ini dipasang untuk mengatasi masalah sertifikat SSL/TLS saat melakukan scraping atau penelusuran DuckDuckGo/Yahoo. Namun, baris ini berdampak **global pada seluruh proses Node.js di Electron** (termasuk komunikasi API sensitif ke Gemini, OpenRouter, penyimpanan API keys, dll). Akibatnya, verifikasi sertifikat SSL dinonaktifkan sepenuhnya, membuka celah bagi penyerang untuk melakukan serangan Man-in-the-Middle (MitM) dan mencuri kredensial pengguna di jaringan.

**Detail Teknis & Berkas Terdampak:**
- **`src/main/tools/web-tools.ts`**: Pengaturan global pada tingkat inisialisasi modul.

**Rencana Solusi:**
1. Hapus baris `process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'` dari [web-tools.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools/web-tools.ts#L24) segera.
2. Untuk memproses request penelusuran web yang rentan terhadap masalah SSL, buat agen HTTPS kustom (`https.Agent` dengan opsi `rejectUnauthorized: false`) dan pasang *hanya* pada pemanggilan `fetch` lokal untuk modul web research tersebut. Jangan biarkan pengaturan ini mempengaruhi modul API key dan provider LLM lainnya.
