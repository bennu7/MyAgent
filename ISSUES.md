# ISSUES — MyAgent Development Tracking (Local Reference Only)

> Dokumen ini adalah referensi lokal untuk tracking issue dan investigasi teknis yang sedang berjalan. Rencana jangka panjang, spesifikasi fitur, dan status fase pengembangan telah dicatat secara terpusat di [PRD.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/PRD.md) dan [AGENTS.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/AGENTS.md).

---

## Roadmap Refactor & Stabilization

**Milestone praktis:**

- **Milestone A — Security & Cleanup:** ✅ DONE
- **Milestone B — IPC Modularization:** ✅ DONE
- **Milestone C — Service Layer:** ✅ DONE
- **Milestone D — Agent Runtime:** ✅ DONE
- **Milestone E — Logger Async:** 🔲 `ISSUE-039`
- **Artifact system:** 🔲 `ISSUE-040`

**Definition of Done refactor besar:**

- [x] `src/main/ipc.ts` hanya menjadi entry point registration.
- [x] Tidak ada file IPC domain yang terlalu besar tanpa alasan.
- [x] Query SQLite utama pindah to service layer.
- [x] Agent loop utama pindah to `src/main/agent/agent-runtime.ts`.
- [x] System prompt, token estimation, approval, dan tool execution terpisah.
- [x] Legacy `src/main/tools.ts` dihapus.
- [x] Tidak ada TLS bypass global.
- [x] `searchCode` tidak memakai shell string raw.
- [x] Filesystem sandbox aman terhadap symlink.
- [ ] Logger tidak lagi memakai synchronous write di hot path.
- [x] `bun run typecheck` berhasil.
- [ ] `bun run lint` berhasil.
- [x] `bun run build` berhasil.

---

## ISSUE-039: Optimasi Performa - Perekaman Log Asinkron di logger.ts

**Status:** 🔲 BELUM DIKERJAKAN

**Deskripsi & Root Cause:**
File logger saat ini ([logger.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/logger.ts)) menggunakan operasi I/O sinkron `appendFileSync` secara intensif untuk menulis setiap entri log ke berkas log. Selama loop agen yang intensif (ketika ada banyak panggilan API LLM, tool executions, dan stream chunking), I/O sinkron ini memblokir Node.js _event loop_ di main process. Hal ini dapat menyebabkan lag parah pada antarmuka pengguna (UI) Electron karena main process tidak dapat memproses antrean pesan IPC secara tepat waktu.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/logger.ts`**: Penggunaan `appendFileSync` di seluruh fungsi perekaman log (`logAgentRequest`, `logToolCall`, `logToolResult`, dll.).
- **`src/main/ipc.ts`**: Menjadi bottleneck sekunder karena memanggil logger secara sinkron di tengah loop eksekusi agen.

**Rencana Solusi:**

1. Ganti seluruh pemanggilan `appendFileSync` dengan versi asinkron (`fs.promises.appendFile` atau stream penulisan writable stream menggunakan `fs.createWriteStream`).
2. Alternatif terbaik: Integrasikan modul logging terstruktur yang didesain khusus untuk Electron seperti `electron-log` atau `pino` yang menangani I/O asinkron secara aman, mendukung rotasi log (log rotation) untuk mencegah penumpukan ukuran file log di disk, dan filter level log (debug, info, warn, error).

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
