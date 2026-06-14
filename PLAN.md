# Handoff Plan: Message UI/UX Finalization

## Current State

Perubahan UI/UX message sedang berada di working tree dan **belum boleh dianggap selesai**.
Turn terakhir terputus setelah implementasi outline response, reduced motion, serta metadata
tool-call. Formatter, typecheck, test, build, dan smoke test belum dijalankan untuk patch terakhir.

Jangan revert perubahan yang sudah ada. Lanjutkan dari working tree saat ini.

## Fitur yang Sudah Diimplementasikan

### Response Markdown

- Lebar baca teks dibatasi sekitar `76ch`, sedangkan tabel dan code block tetap dapat memakai
  lebar message.
- Heading, paragraph, list, blockquote, inline code, dan separator memiliki spacing lebih rapat.
- Tabel menggunakan minimum width dan horizontal scroll agar kolom tidak gepeng.
- Tabel panjang memiliki vertical viewport dan sticky header.
- Tabel memiliki tombol copy.
- Respons dengan minimal tiga heading memiliki collapsible response outline.

### Thinking dan Tool Calls

- Urutan message: `Thinking -> Tool calls -> Answer`.
- Thinking dan tool-call panel memakai lebar 60% pada layar lebar dan 100% pada layar sempit.
- Reasoning panjang memiliki preview delapan baris, expand/collapse per step, dan expand all.
- Tool calls panjang memiliki internal vertical scroll.
- Tool arguments dan result memiliki horizontal overflow indicator serta tombol copy.
- Helper baru:
  `src/renderer/src/components/ui/horizontal-overflow.tsx`.

### Patch Terakhir yang Belum Diverifikasi

- Migration `016_add_tool_call_metadata` menambah:
  - `tool_calls.duration_ms`
  - `tool_calls.result_size_bytes`
- Runtime meneruskan `toolCallId`, duration, result size, dan status `failed`.
- Renderer menampilkan metadata seperti `completed · 180 ms · 4.2 KB`.
- Tool result yang memiliki field `error` ditandai failed dan otomatis dibuka satu kali.
- Global `prefers-reduced-motion` ditambahkan.
- Response outline ditambahkan ke Markdown renderer.

## Langkah Berikutnya

### 1. Format dan Periksa Patch

```bash
bunx prettier --write \
  packages/shared/src/types/ipc.d.ts \
  src/main/agent/agent-runtime.ts \
  src/main/db.ts \
  src/main/ipc/tool-call-ipc.ts \
  src/main/services/conversation-service.ts \
  src/preload/index.ts \
  src/renderer/src/components/ToolCallsAccordion.tsx \
  src/renderer/src/components/chat/ChatMessageList.tsx \
  src/renderer/src/components/chat/MessageItem.tsx \
  src/renderer/src/components/markdown/MarkdownRenderer.tsx \
  src/renderer/src/components/markdown/StandardCodeBlock.tsx \
  src/renderer/src/components/ui/horizontal-overflow.tsx \
  src/renderer/src/hooks/chat/useAgentExecution.ts \
  src/renderer/src/hooks/chat/useChatToolCalls.ts \
  src/renderer/src/index.css \
  src/renderer/src/types/chat.ts

git diff --check
```

### 2. Jalankan Verifikasi Otomatis

```bash
bun run typecheck
bun run test:run
bun run build
```

`bun run lint` kemungkinan masih gagal karena incompatibility existing antara ESLint 10 dan
`eslint-plugin-react`. Catat error tersebut, tetapi jangan menganggapnya sebagai regresi patch
sebelum rule berhasil memindai source.

### 3. Perbaiki Error yang Paling Mungkin

Periksa area berikut jika typecheck/build gagal:

1. `useAgentExecution.ts`
   - Pastikan object mapping persisted tool calls memiliki comma yang benar.
   - Pastikan event `onToolCall` dan `onToolCallComplete` memakai `toolCallId`.

2. `packages/shared/src/types/ipc.d.ts` dan `src/preload/index.ts`
   - Sinkronkan status tool menjadi `'executing' | 'completed' | 'failed'`.
   - Sinkronkan `durationMs` dan `resultSizeBytes`.

3. `MarkdownRenderer.tsx`
   - Periksa penggunaan `useId`, heading ID, dan response outline.
   - Pastikan heading dengan nama sama mendapat ID unik.

4. Migration 016
   - Jalankan aplikasi sekali dan pastikan migration berhasil.
   - Jangan mengubah migration lama yang sudah pernah dijalankan.

### 4. Tambahkan Test Terfokus

Minimal tambahkan test untuk helper yang mudah dipisahkan:

- Parsing Markdown heading:
  - mengabaikan heading di fenced code block;
  - hanya mengambil `h1` sampai `h3`;
  - menangani duplicate heading ID.
- Formatting tool metadata:
  - duration dalam ms dan detik;
  - ukuran B, KB, dan MB;
  - result dengan field `error` menghasilkan status failed.

Jika helper masih berada di dalam component, ekstrak ke file utility kecil agar dapat dites tanpa
merender seluruh Electron UI.

### 5. Smoke Test Electron

```bash
bun run dev
```

Uji skenario berikut:

1. Respons memiliki minimal tiga heading:
   - outline muncul;
   - klik item menuju heading yang benar;
   - duplicate heading tidak menuju elemen yang sama.

2. Tabel besar:
   - sticky header tetap terlihat ketika scroll vertikal;
   - fade/arrow horizontal muncul hanya ketika overflow;
   - tombol copy menghasilkan isi tabel.

3. Tool sukses:
   - duration dan result size tampil;
   - arguments/result dapat dicopy;
   - tool dengan nama sama pada step yang sama tidak saling menimpa.

4. Tool gagal:
   - status merah `failed`;
   - detail otomatis terbuka satu kali;
   - error utama terlihat tanpa membaca JSON penuh;
   - pengguna tetap dapat menutup detail secara manual.

5. Reduced motion:
   - aktifkan reduce motion di OS;
   - pulse, smooth scroll, dan accordion tidak memakai animasi panjang.

### 6. Review Akhir

```bash
git status --short
git diff --stat
git diff
```

Pastikan tidak ada file preview sementara di `scratch/`, tidak ada generated build artifact yang
ikut berubah, dan jangan membuat commit kecuali diminta user.

## Catatan Arsitektur

- Penyatuan reasoning dan tool calls menjadi satu chronological activity timeline belum dilakukan.
  Itu membutuhkan schema event ordering dan persistensi baru, sehingga sebaiknya menjadi task
  terpisah.
- Collapse untuk respons ekstrem lebih dari sekitar 200 baris juga belum dibuat.
- Keyboard navigation antar-heading/tool-step belum dibuat.

---

## Plan: Auto-collapse Reasoning & Tool Calls saat Response Selesai

### Dua Case

#### Case A — Response Baru Selesai Streaming

Saat streaming selesai, Reasoning dan ToolCallsAccordion yang tadinya terbuka otomatis harus
**collapse**, kecuali ada failed tool.

State transition:

- `isStreaming=true` → open (user lihat live activity)
- `isStreaming=false` → closed (fokus ke jawaban akhir)
- Exception: `failedCount > 0` → tetap open agar user sadar ada error

**`MessageReasoningBlock`** — sudah benar via `wasThinkingRef` + effect collapse-on-done.
Tidak perlu diubah.

**`ToolCallsAccordion`** — belum ada logic collapse-on-done. Perlu:

- Tambah prop `isStreaming: boolean`
- Effect baru:
  ```ts
  useEffect(() => {
    if (!isStreaming && !hasRunningTool && failedCount === 0) {
      setIsOpen(false)
    }
  }, [isStreaming, hasRunningTool, failedCount])
  ```
- Pass prop `isStreaming` dari `MessageContentBlock` atau `MessageItem`

#### Case B — Response dari History (pesan lama, bukan streaming)

Pesan lama dimuat dari DB. `isStreaming` tidak pernah true — tidak ada transisi.
Init state harus langsung collapsed.

- `MessageReasoningBlock`: `useState(isThinking)` = false untuk history — **sudah benar** ✅
- `ToolCallsAccordion`: `useState(hasRunningTool || !isLongList)`:
  - Untuk history `hasRunningTool` selalu false
  - Tapi `!isLongList` masih `true` untuk list ≤ 12 → **ini yang bikin semua history tool calls terbuka**

  Fix: ubah init state menjadi `useState(hasRunningTool)` — collapsed by default untuk semua
  history, terbuka hanya kalau ada running tool (tidak mungkin di history).

#### Case C — Reasoning Parts Pendek Terlalu Banyak (Bonus)

Saat `isThinking=true` dengan banyak step pendek (Agent activity), semua parts ditampilkan flat
tanpa collapse per-item karena threshold 8 baris tidak tercapai. User harus scroll panjang.

Fix: saat `isThinking=true` dan parts > 5, tampilkan hanya **3 parts terakhir**, sisanya collapsed
dengan "show N earlier steps" button.

### "On this response" (ResponseOutline)

Dari screenshot: outline collapsed padahal harusnya expanded untuk response terbaru.
Fix: ubah init state di `ResponseOutline.tsx` dari `useState(false)` ke `useState(true)`.

### Files yang Diubah

| File                                             | Perubahan                                                                                   |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `ToolCallsAccordion.tsx`                         | Tambah prop `isStreaming`; fix init `useState(hasRunningTool)`; tambah effect close-on-done |
| `MessageContentBlock.tsx` atau `MessageItem.tsx` | Pass `isStreaming` ke `ToolCallsAccordion`                                                  |
| `ResponseOutline.tsx`                            | Ubah init state ke `useState(true)`                                                         |
| `MessageReasoningBlock.tsx`                      | (Case C) Limit visible parts ke 3 terbaru saat thinking aktif                               |
