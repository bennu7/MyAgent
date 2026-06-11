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

- [x] `src/main/ipc.ts` hanya menjadi entry point registration.
- [x] Tidak ada file IPC domain yang terlalu besar tanpa alasan.
- [x] Query SQLite utama pindah to service layer.
- [x] Agent loop utama pindah to `src/main/agent/agent-runtime.ts`.
- [x] System prompt, token estimation, approval, dan tool execution terpisah.
- [x] Legacy `src/main/tools.ts` dihapus.
- [ ] Tidak ada TLS bypass global.
- [ ] `searchCode` tidak memakai shell string raw.
- [ ] Filesystem sandbox aman terhadap symlink.
- [ ] Logger tidak lagi memakai synchronous write di hot path.
- [x] `bun run typecheck` berhasil.
- [ ] `bun run lint` berhasil.
- [x] `bun run build` berhasil.

## ISSUE-047: Optimasi Fitur Kompresi Obrolan (/compact) & Perbaikan Inline Code Wrapping

**Status:** ✅ SELESAI

**Deskripsi & Root Cause:**

1. **Verbose Chat Summary**: Mekanisme kompresi obrolan (`/compact`) manual maupun otomatis menghasilkan ringkasan yang terlalu panjang dan bertele-tele karena instruksi prompt aslinya terlalu bertele-tele, sehingga model cenderung meniru gaya tersebut. Ringkasan yang terlalu panjang memboroskan token context window pada asisten di turn berikutnya.
2. **Inline Code Overflow**: Kode inline yang panjang (seperti kalimat panjang di dalam tanda kutip kode backticks) meluber keluar dari batas kontainer gelembung obrolan (_chat bubble_). Hal ini karena elemen `<code>` inline tidak memiliki instruksi pembungkusan kata (_word wrap_) default.

**Berkas Terdampak:**

- `src/main/agent/agent-runtime.ts`
- `src/main/providers/agentrouter-sanitize.ts`
- `src/renderer/src/components/markdown/StandardCodeBlock.tsx`

**Rencana Solusi:**

1. **Aggressive Compaction Prompt**:
   - Mempersingkat `summarizerSystem` dan instruksi prompt user di `agent-runtime.ts` agar model menghasilkan ringkasan sangat padat (maksimal 200 token) terstruktur di bawah tiga tajuk: `Decisions | Fixed | Next`.
   - Menginstruksikan asisten untuk mempertahankan informasi krusial seperti path file, nama variabel, dan signature fungsi.
   - Menyelaraskan konstanta `AGENTROUTER_SUMMARIZE_INSTRUCTION` di `agentrouter-sanitize.ts` dengan format baru.
2. **Inline Code wrapping**:
   - Menambahkan kelas `break-words` dan `whitespace-pre-wrap` pada elemen `<code>` inline di `StandardCodeBlock.tsx` untuk memastikan teks membungkus secara otomatis.

**Acceptance Criteria:**

- [x] Prompt kompresi dipersingkat dan memiliki batasan ≤200 token.
- [x] Output asisten terstruktur di bawah `Decisions | Fixed | Next`.
- [x] Path file, nama variabel, dan signature fungsi dipertahankan.
- [x] Kode inline panjang tidak meluber keluar dari gelembung chat.
- [x] `npm run typecheck` and `npm run build` berhasil.

---

## ISSUE-046: Refactor Scroll Stability — Eliminasi Multi-RAF Chain & Konsolidasi Scroll Effects

**Status:** ✅ SELESAI

**Deskripsi & Root Cause:**
Implementasi scroll di `ChatPanel.tsx` saat ini menggunakan tiga `useLayoutEffect` yang berbeda-beda namun semua watch `messages` dan/atau `activeSessionId` secara bersamaan. Ini menyebabkan scroll dipanggil berulang kali dalam satu render cycle dengan urutan yang tidak deterministik. Ditambah `scrollContainerToBottom` sendiri memiliki `requestAnimationFrame` di dalamnya, sehingga dari satu sesi switch bisa terjadi hingga 4 level nested RAF calls sebelum scroll selesai.

Masalah konkret:

1. **Multi-RAF nested**: `handleScrollToBottom` memanggil `scrollContainerToBottom` (yang berisi 1 rAF) lalu membungkusnya dalam 2 rAF lagi → hingga 4 frame delay untuk scroll button click.
2. **Triple-RAF cascade saat session switch**: `useLayoutEffect [messages, activeSessionId]` menjalankan `frameId1` + `frameId2 → frameId3`, masing-masing memanggil `scrollContainerToBottom` yang sudah punya rAF sendiri.
3. **Tiga `useLayoutEffect` overlapping**: Semua watch `messages`/`activeSessionId`, dikoordinasikan via `skipPinnedScrollRef` flag yang fragile dan di-set di dua tempat berbeda.
4. **`content-visibility: auto` di `MessageItem`**: Bertentangan dengan pernyataan di catatan ISSUE-045 — `content-visibility: auto` sebenarnya tidak menjamin Cmd+F berfungsi untuk off-screen items di semua browser. Tradeoff ini tidak worth it untuk chat ~30–200 messages.

**Berkas Terdampak:**

- `src/renderer/src/lib/chat-scroll.ts`
- `src/renderer/src/components/chat/ChatPanel.tsx`
- `src/renderer/src/components/chat/MessageItem.tsx`

**Rencana Solusi:**

1. **Simplify `scrollContainerToBottom`** — hapus double `scrollTop` + rAF di dalamnya, ganti dengan satu `el.scrollTop = el.scrollHeight` langsung. Fungsi ini harus synchronous tanpa side effect async.

2. **Konsolidasi 3 `useLayoutEffect` menjadi 2 yang jelas scope-nya:**
   - Effect 1 (session switch): Watch `activeSessionId` — scroll ke bawah segera saat sesi berganti, reset `prevMessageCountRef`.
   - Effect 2 (streaming / new messages): Watch `messages` + `isLoading` — scroll hanya jika user sedang pinned ke bawah dan ada pesan baru atau sedang loading.
   - Hapus `skipPinnedScrollRef` flag, ganti dengan `prevSessionIdRef` untuk membedakan session-switch vs new-message.

3. **Simplify `handleScrollToBottom`** — hapus nested rAF chain, cukup `scrollContainerToBottom(container, 'smooth')` sekali.

4. **Hapus `content-visibility: auto`** dari `MessageItem.tsx` — render semua message secara normal, Cmd+F bekerja out of the box.

**Acceptance Criteria:**

- [x] `scrollContainerToBottom` tidak mengandung `requestAnimationFrame`.
- [x] Session switch scroll hanya dipanggil dari satu effect.
- [x] Tidak ada `skipPinnedScrollRef` atau flag koordinasi antar-effect lainnya.
- [x] `content-visibility: auto` dihapus dari `MessageItem`.
- [x] Cmd+F berfungsi untuk semua message yang ada di DOM.
- [x] `bun run typecheck` dan `bun run build` berhasil.

---

## ISSUE-045: Keyset Pagination Riwayat Chat, Optimasi Pencarian Cmd + F, dan Stabilitas Scroll

**Status:** ✅ SELESAI

**Catatan Implementasi:**

- **Keyset Pagination Database & IPC**: Menambahkan cursor pagination menggunakan `beforeId` dan `beforeCreatedAt` pada fungsi `listConversations` di `src/main/services/conversation-service.ts` dengan query SQLite keyset pagination `(created_at < ? OR (created_at = ? AND id < ?))` untuk menjamin data ditarik secara kronologis tanpa duplikasi data. Meneruskan parameter ini melalui IPC handler `'conversation:list'` di `src/main/ipc/conversation-ipc.ts`.
- **CSS content-visibility: auto**: Mengintegrasikan properti CSS modern `content-visibility: auto` dan `contain-intrinsic-size: auto 80px` di pembungkus terluar `MessageItem.tsx`. Browser melewatkan painting & layout elemen di luar viewport untuk menjaga performa rendering, sementara teks tetap berada di DOM sehingga pencarian browser bawaan (**Cmd + F**) tetap mendeteksi kata kunci, menyorotinya, dan bergulir otomatis.
- **Spinner Loading & Unread Badge**: Menyematkan loading spinner di atas list obrolan ketika sedang memuat halaman riwayat lama (`isFetchingMore` bernilai `true`), dan menambahkan indikator bulatan aksen berdenyut (_unread pulsing dot_) di atas `ScrollToBottomButton.tsx` ketika ada pesan asisten mengalir masuk saat user sedang berada di tengah (`!isNearBottom`).
- **Penyelarasan Scroll Berbasis Frame (RAF Cascade)**: Menerapkan **triple-RAF cascade** di `ChatPanel.tsx` saat pindah sesi obrolan (dengan pembersihan frame via `cancelAnimationFrame` untuk menghindari race condition), serta **double-RAF fallback** di handler `handleScrollToBottom` tombol klik untuk mengunci scroll tepat di dasar layar sesaat setelah pemuatan tinggi elemen dinamis selesai.

**Deskripsi & Root Cause:**
Sebelumnya, riwayat obrolan di-load sekaligus dalam jumlah besar atau terbatas hanya beberapa pesan terbaru tanpa opsi memuat riwayat lama secara bertahap (pagination). Hal ini membebani rendering obrolan yang panjang.
Selain itu, ketika menggunakan DOM virtualisasi biasa, pencarian bawaan browser (**Cmd + F**) tidak dapat menemukan teks di luar viewport karena elemen tersebut dibuang dari DOM.
Dengan diterapkannya `content-visibility: auto`, browser menghemat CPU/GPU dengan tidak menggambar elemen di luar viewport namun tetap menyimpannya di DOM (sehingga tetap searchable). Namun, ini menimbulkan tantangan baru di mana tinggi container berubah dinamis saat pengguna melakukan scroll, yang menyebabkan scroll jumping atau posisi scroll yang tidak presisi saat berpindah sesi atau mengklik tombol scroll ke bawah.

**Berkas Terdampak:**

- **`src/main/services/conversation-service.ts`**: Modifikasi query SQLite dengan filter keyset pagination.
- **`src/main/ipc/conversation-ipc.ts`**: Teruskan cursor parameter dari IPC ke service layer.
- **`src/preload/index.ts` & `packages/shared/src/types/ipc.d.ts`**: Update typing IPC.
- **`src/renderer/src/hooks/useChatHistory.ts`**: Tambahkan opsi pagination pada loadHistory hook.
- **`src/renderer/src/components/chat/MessageItem.tsx`**: CSS `content-visibility` & `contain-intrinsic-size`.
- **`src/renderer/src/components/chat/ChatMessageList.tsx`**: Tambahkan spinner loading di bagian atas.
- **`src/renderer/src/components/chat/ScrollToBottomButton.tsx`**: Indikator unread pulsing badge.
- **`src/renderer/src/components/chat/ChatPanel.tsx`**: Integrasikan pagination scroll-up, unread tracking, triple-RAF cascade dengan cleanup animation frame pada pindah sesi, dan double-RAF fallback pada tombol scroll-to-bottom.
- **`src/renderer/src/lib/chat-scroll.ts`**: Pembaruan `scrollContainerToBottom` dengan pattern double scroll.

**Acceptance Criteria:**

- [x] Pemuatan pesan awal dibatasi hingga 30 item terbaru.
- [x] Menggulir ke atas (< 50px) secara otomatis memicu prepend 30 riwayat pesan sebelumnya.
- [x] Scrollbar tidak berguncang (_jumping_) saat pesan lama ditambahkan di bagian atas.
- [x] Pencarian native browser (Cmd + F) tetap mendeteksi elemen obrolan yang sedang tidak berada di viewport.
- [x] Pindah sesi obrolan otomatis menggulir halaman ke dasar layar secara presisi.
- [x] Indikator unread pulsing dot menyala di atas tombol scroll-to-bottom jika ada pesan asisten baru yang masuk saat posisi user sedang di atas.
- [x] Semua pengujian unit vitest sukses tanpa regresi.

---

## ISSUE-044: Optimasi Adaptive Search/Read Quota di Agent Runtime

**Status:** ✅ SELESAI

**Catatan Implementasi:**

- Pemisahan Logika: Logika intent classification dan quota resolution dipisahkan sepenuhnya ke berkas baru `src/main/agent/search-read-quota.ts` agar mudah diuji secara modular.
- Klasifikasi Intent Lokal Heuristik: Menggunakan prioritas bertahap (`explicit_audit`, `large_refactor`, `debugging`, `targeted_edit`, `codebase_analysis`, `simple_question`) dan menyaring kasus false-positive (seperti standalone "jelaskan" atau "security").
- Resolusi Quota Adaptif: Mengintegrasikan quota resolver adaptif menggantikan `MAX_SEARCH_QUOTA = 6` statis di `src/main/agent/agent-runtime.ts`.
- Deteksi Duplikat Stabil: Menerapkan helper `stableStringify()` untuk melakukan normalisasi key argumen pada duplicate detector agar perbandingan duplikat argumen menjadi deterministik.
- Suntikan Peringatan Quota Cerdas: Menyuntikkan `_quotaWarning` pada context response tool bagi LLM hanya jika sisa kuota tinggal 2 atau 1 pemanggilan saja. Informasi warning ini diisolasi sepenuhnya dan tidak disimpan di database SQLite maupun dikirimkan ke visualisasi UI history.
- Unit Test Suite: Membuat unit test suite baru `src/main/agent/__tests__/search-read-quota.test.ts` untuk memverifikasi fungsionalitas klasifikasi intent, resolusi kuota, pencegahan loop, dan pembersihan false-positives.

**Deskripsi & Root Cause:**
Saat ini `src/main/agent/agent-runtime.ts` memiliki dua lapis pengamanan untuk mencegah pemborosan token dan _infinite loop_ tool call:

1. **Duplicate tool call detector**: memblokir tool call yang memakai nama tool dan argumen persis sama dengan panggilan sebelumnya.
2. **Static search/read quota**: membatasi gabungan pemanggilan `searchCode` dan `readFile` maksimal 6 kali per single turn.

Lapisan pertama sudah efektif untuk mencegah loop argumen identik, terutama pada model yang cenderung mengulang tindakan seperti `glm-5.1`. Namun, lapisan kedua terlalu konservatif untuk tugas yang membutuhkan analisis codebase mendalam, misalnya refactor besar, audit arsitektur, investigasi lintas modul, atau eksplorasi project baru. Akibatnya, agen dapat berhenti terlalu cepat sebelum memahami struktur utama codebase.

**Masalah Utama:**
Batas statis `MAX_SEARCH_QUOTA = 6` tidak membedakan antara:

- pertanyaan sederhana yang hanya butuh 1–3 pembacaan file,
- perubahan terarah yang butuh 5–8 pembacaan,
- investigasi/refactor lintas modul yang wajar membutuhkan 15–20 operasi search/read,
- audit besar yang mungkin butuh lebih banyak tetapi tetap harus punya hard cap.

Karena duplicate detector sudah ada, risiko loop tanpa batas lebih rendah dibanding sebelumnya. Maka batas search/read sebaiknya dibuat **adaptif berdasarkan intent prompt, kompleksitas tugas, dan sinyal runtime**, bukan angka tunggal untuk semua request.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/agent/agent-runtime.ts`**: Ganti konstanta statis `MAX_SEARCH_QUOTA` menjadi mekanisme resolver kuota adaptif.
- **`src/main/services/system-prompt-service.ts`**: Tambahkan instruksi agar agen melakukan eksplorasi bertahap, menghindari pembacaan file acak, dan menyintesis hasil ketika kuota mendekati batas.
- **Test baru di `src/main/agent/__tests__/`**: Uji resolver kuota dan guard terhadap duplikasi.

**Rencana Solusi:**

1. **Pertahankan duplicate detector sebagai guard utama anti-loop.**
   - Tetap blokir panggilan tool dengan nama dan argumen identik.
   - Pertimbangkan normalisasi argumen sebelum `JSON.stringify` agar urutan key object tidak mempengaruhi deteksi duplikat.

2. **Ganti kuota statis menjadi adaptive quota resolver.**
   - Buat fungsi seperti `resolveSearchReadQuota(input)` yang menerima sinyal:
     - prompt user,
     - jenis task terdeteksi,
     - model/provider,
     - `maxSteps`,
     - ukuran context budget,
     - apakah ini sesi baru atau sesi dengan history besar.

3. **Gunakan tier kuota awal yang eksplisit.**

   ```txt
   simple_question      → 4 search/read ops
   targeted_edit        → 8 search/read ops
   debugging            → 10 search/read ops
   codebase_analysis    → 15 search/read ops
   large_refactor       → 20 search/read ops
   explicit_audit       → 25 search/read ops hard cap
   ```

   Catatan: menaikkan global default langsung dari 6 ke 20 memang cepat, tetapi lebih aman jika 20 hanya berlaku untuk tugas yang jelas membutuhkan analisis lintas file.

4. **Tambahkan hard cap global tetap.**
   - Misalnya `MAX_SEARCH_READ_HARD_CAP = 25` agar adaptive resolver tidak bisa membuka eksplorasi tanpa batas.
   - Jika `maxSteps` lebih kecil dari hard cap, kuota search/read tidak boleh melebihi `maxSteps`.

5. **Bedakan `searchCode` dan `readFile` secara granular.**
   - `searchCode` biasanya lebih murah untuk orientasi awal.
   - `readFile` bisa lebih mahal karena membawa konten panjang.
   - Pertimbangkan budget terpisah:
     - `searchCode`: lebih longgar,
     - `readFile`: lebih ketat,
     - atau gunakan weighted budget: `searchCode = 1`, `readFile = 2`.

6. **Tambahkan sinyal berhenti yang lebih halus.**
   - Saat kuota tersisa 2–3 operasi, tool result/error message harus menginstruksikan model untuk memilih file paling relevan saja.
   - Saat kuota habis, instruksikan model untuk menyintesis jawaban dari temuan yang sudah ada.

7. **Tambahkan observability.**
   - Log quota tier yang dipilih, jumlah `searchCode`, jumlah `readFile`, dan alasan pemilihan tier.
   - Ini penting untuk tuning nilai kuota setelah diuji pada project nyata.

**Contoh Arah Implementasi:**

```ts
const SEARCH_READ_QUOTA_BY_TASK = {
  simple_question: 4,
  targeted_edit: 8,
  debugging: 10,
  codebase_analysis: 15,
  large_refactor: 20,
  explicit_audit: 25
} as const

const MAX_SEARCH_READ_HARD_CAP = 25

function resolveSearchReadQuota(input: {
  prompt: string
  maxSteps: number
  model: string
  contextLimit: number
}): number {
  const taskType = classifyTaskIntent(input.prompt)
  const quota = SEARCH_READ_QUOTA_BY_TASK[taskType]
  return Math.min(quota, input.maxSteps, MAX_SEARCH_READ_HARD_CAP)
}
```

**Heuristik Prompt untuk Task Type:**

- `simple_question`: pertanyaan konseptual, klarifikasi kecil, atau permintaan tanpa perubahan kode.
- `targeted_edit`: user menyebut file/fungsi spesifik atau bug yang scope-nya jelas.
- `debugging`: user menyebut error, stacktrace, failing test, atau reproduksi bug.
- `codebase_analysis`: user meminta memahami struktur, mencari root cause lintas modul, atau review arsitektur.
- `large_refactor`: user meminta refactor besar, pecah modul, migrasi arsitektur, atau perubahan lintas layer.
- `explicit_audit`: user meminta audit/security review/performance review menyeluruh.

**Acceptance Criteria:**

- [x] `MAX_SEARCH_QUOTA = 6` tidak lagi menjadi batas tunggal untuk semua prompt.
- [x] Tugas sederhana tetap dibatasi ketat agar tidak boros token.
- [x] Tugas analisis/refactor besar bisa menggunakan 15–20 operasi search/read secara aman.
- [x] Ada hard cap global untuk mencegah eksplorasi tanpa batas.
- [x] Duplicate tool call detector tetap aktif dan diuji.
- [x] Unit test mencakup minimal: simple question, targeted edit, debugging, codebase analysis, large refactor, explicit audit.
- [x] Log runtime menunjukkan quota tier yang dipilih dan jumlah operasi search/read yang dipakai.

**Manual Test yang Disarankan:**

1. Prompt sederhana: “jelaskan fungsi file ini” → pastikan kuota rendah dan agen tidak eksplorasi berlebihan.
2. Prompt targeted edit: “perbaiki bug di komponen X” → pastikan agen bisa membaca file terkait tanpa menyentuh banyak modul.
3. Prompt debugging: berikan error/stacktrace → pastikan agen bisa mencari root cause lintas 8–10 operasi.
4. Prompt refactor besar: “pecah `ipc.ts` dan agent runtime” → pastikan agen tidak berhenti prematur di operasi ke-6.
5. Prompt loop-risk: minta model mencari hal yang sama berulang → pastikan duplicate detector tetap memblokir tool call identik.
6. Prompt audit besar: “audit security filesystem tools” → pastikan kuota naik tetapi berhenti di hard cap.

**Catatan Keputusan:**
Solusi yang paling seimbang bukan menaikkan global default langsung dari 6 ke 20 untuk semua request, melainkan menaikkan kuota secara **kondisional**. Nilai 15–20 cocok untuk `codebase_analysis` dan `large_refactor`, sedangkan prompt sederhana tetap perlu guard rendah agar biaya token dan latency tetap terkendali.

---

## ISSUE-041: Pencegahan Tool Call Loop & Pemborosan Token di Agent Runtime

**Status:** ✅ SELESAI

**Deskripsi & Root Cause:**
Model (khususnya `glm-5.1`) terkadang terjebak dalam _infinite loop_ (mencapai 50 langkah maks) dengan memanggil tool `searchCode` atau `readFile` secara berulang-ulang dengan parameter yang sama. Hal ini memboroskan token context window secara masif.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/agent/agent-runtime.ts`**: Menambahkan pelacak duplikat lintas langkah (`executedToolCalls`) dan kuota pembatas operasi pencarian/pembacaan (`MAX_SEARCH_QUOTA`).
- **`src/main/services/system-prompt-service.ts`**: Menyuntikkan aturan perilaku _self-limiting stopping criteria_ dan panduan penelusuran dependensi impor secara paralel.

**Catatan Implementasi:**

- Loop Detector lintas langkah berhasil memblokir panggilan tool redundan dan mengembalikan pesan kesalahan sistem secara otomatis.
- Kuota batas operasi pencarian memotong panggilan berlebih (maksimal 6) dan memerintahkan model untuk segera menyimpulkan respons.
- Panduan sistem prompt yang baru berhasil diintegrasikan.

---

## ISSUE-042: Perbaikan State Real-time Update Saat Pindah Session

**Status:** ✅ SELESAI

**Deskripsi & Root Cause:**
Ketika satu session sedang running di background dan user berpindah session lalu kembali lagi, data streaming respons dan live tool calls menghilang dari layar. Ini disebabkan oleh penimpaan Zustand store oleh database SQLite lama (yang belum terisi respons asisten baru karena asisten belum selesai berjalan) saat `useEffect` me-load history sesudah session berganti.

**Detail Teknis & Berkas Terdampak:**

- **`src/renderer/src/components/chat/ChatPanel.tsx`**: Menambahkan proteksi `loadChatHistory` agar tidak me-load/menimpa cache pesan di Zustand store jika session target sedang berstatus aktif berjalan (`isRunning && hasCachedMessages`).

**Catatan Implementasi:**

- Cache Zustand dipertahankan secara utuh dan respons serta live tool calls yang sedang berjalan di background tetap terender secara instan saat user berpindah kembali ke sesi tersebut.

---

## ISSUE-043: Implementasi Pilihan Model AI Spesifik Per Session

**Status:** ✅ SELESAI

**Deskripsi & Root Cause:**
Sebelumnya, model AI pilihan bersifat global di seluruh aplikasi. Pengguna ingin pilihan model terisolasi secara spesifik per sesi obrolan (1 session 1 model) dan tersimpan secara persisten.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/db.ts`**: Migrasi `012_add_selected_model_to_chat_sessions` menambahkan kolom `selected_model TEXT` di tabel `chat_sessions`.
- **`src/main/services/chat-session-service.ts` & `src/main/ipc/chat-session-ipc.ts`**: Menambahkan interface `selected_model` dan metode IPC handler `'chat-session:update-model'`.
- **`src/preload/index.ts` & `packages/shared/src/types/ipc.d.ts`**: Mengekspos API `chatSession.updateModel`.
- **`src/renderer/src/stores/chat-session-store.ts`**: Menambahkan `selected_model` di store dan implementasi `updateSessionModel`.
- **`src/renderer/src/components/chat/ChatPanel.tsx`**: Menyinkronkan model aktif sesi target saat user berpindah sesi obrolan.
- **`src/renderer/src/components/dropdowns/ModelDropdown.tsx`**: Merekam preferensi model per sesi saat user memilih model secara manual.

**Catatan Implementasi:**

- Preferensi model AI kini terisolasi per sesi obrolan, tersimpan secara persisten di SQLite database, dan menyinkronkan UI dropdown model secara otomatis ketika sesi aktif berganti.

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
File logger saat ini ([logger.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/logger.ts)) menggunakan operasi I/O sinkron `appendFileSync` secara intensif untuk menulis setiap entri log ke berkas log. Selama loop agen yang intensif (ketika ada banyak panggilan API LLM, tool executions, dan stream chunking), I/O sinkron ini memblokir Node.js _event loop_ di main process. Hal ini dapat menyebabkan lag parah pada antarmuka pengguna (UI) Electron karena main process tidak dapat memproses antrean pesan IPC secara tepat waktu.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/logger.ts`**: Penggunaan `appendFileSync` di seluruh fungsi perekaman log (`logAgentRequest`, `logToolCall`, `logToolResult`, dll.).
- **`src/main/ipc.ts`**: Menjadi bottleneck sekunder karena memanggil logger secara sinkron di tengah loop eksekusi agen.

**Rencana Solusi:**

1. Ganti seluruh pemanggilan `appendFileSync` dengan versi asinkron (`fs.promises.appendFile` atau stream penulisan writable stream menggunakan `fs.createWriteStream`).
2. Alternatif terbaik: Integrasikan modul logging terstruktur yang didesain khusus untuk Electron seperti `electron-log` atau `pino` yang menangani I/O asinkron secara aman, mendukung rotasi log (log rotation) untuk mencegah penumpukan ukuran file log di disk, dan filter level log (debug, info, warn, error).

---

## ISSUE-038: Refaktorisasi Arsitektur - Pemecahan Berkas Monolitik ipc.ts

**Status:** ✅ SELESAI

**Catatan Implementasi:**

- `buildSystemPrompt` dipindahkan ke `src/main/services/system-prompt-service.ts`.
- ReAct loop, `trimMessagesToBudget`, `rehydrateHistory`, `summarizeRows` diekstraksi ke `src/main/agent/agent-runtime.ts`.
- Safety approval tracking (`pendingApprovals`) dipisahkan ke `src/main/agent/approval-manager.ts`.
- IPC handler per domain: `project-ipc.ts`, `conversation-ipc.ts`, `chat-session-ipc.ts`, `settings-ipc.ts`, `model-ipc.ts`, `terminal-ipc.ts`, `agent-ipc.ts`.
- `src/main/ipc.ts` menjadi router tipis murni yang hanya meregistrasi sub-router domain.
- Query SQLite utama dipindahkan ke `src/main/services/`.

---

## ISSUE-037: Pembersihan Kode - Penghapusan Berkas Legacy src/main/tools.ts

**Status:** ✅ SELESAI

**Catatan Implementasi:**

- File `src/main/tools.ts` telah dihapus sepenuhnya dari direktori fisik.
- Seluruh referensi impor telah dialihkan ke registri modern di folder `src/main/tools/`.
- Verifikasi build/typecheck sukses dan tidak ada efek samping.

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
Fungsi `resolveSafePath` di file [filesystem-tools.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/tools/filesystem-tools.ts#L58-L68) bertugas memastikan agen tidak mengakses file di luar direktori proyek (sandbox escape protection). Namun, fungsi ini hanya mengandalkan `path.resolve` dan pencocokan string awalan proyek. Jika agen (atau penyerang) membuat _symbolic link_ di dalam direktori proyek yang mengarah ke file penting di luar folder proyek (seperti `/etc/passwd` atau kunci SSH), `path.resolve` tidak menyelesaikan path fisik aslinya. Agen dapat menggunakan tool `readFile` untuk melewati batasan proyek.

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
2. Untuk memproses request penelusuran web yang rentan terhadap masalah SSL, buat agen HTTPS kustom (`https.Agent` dengan opsi `rejectUnauthorized: false`) dan pasang _hanya_ pada pemanggilan `fetch` lokal untuk modul web research tersebut. Jangan biarkan pengaturan ini mempengaruhi modul API key dan provider LLM lainnya.
