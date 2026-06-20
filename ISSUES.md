# ISSUES — MyAgent Development Tracking

> Dokumen ini adalah referensi lokal untuk tracking issue dan investigasi teknis yang sedang berjalan. Rencana jangka panjang, spesifikasi fitur, dan status fase pengembangan telah dicatat secara terpusat di [PRD.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/PRD.md) dan [AGENTS.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/AGENTS.md).

---

## ISSUE-041: Fitur Fase 1C (Optimasi) - Sinkronisasi Budget Konteks Fallback & Pelacakan Penggunaan Model

**Status:** 🔲 BELUM DIKERJAKAN (Ditunda untuk dioptimasi nanti)

**Deskripsi & Root Cause:**
Saat model utama mengalami gangguan dan sistem melakukan failover ke model fallback, payload obrolan yang sudah disiapkan untuk model utama (misalnya Model A dengan limit 200k) langsung dikirim ke model fallback (misalnya Model B dengan limit 128k). Hal ini berisiko memicu error _context length exceeded_ dari provider API fallback jika ukuran payload melebihi limit barunya.
Selain itu, database `conversations` saat ini tidak merekam jenis model/provider yang sebenarnya memproses turn tersebut, sehingga UI tidak dapat memantau dan menampilkan metadata model usage/fallback secara transparan.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/agent/agent-runtime.ts`**: Perlu ditambahkan logika penanganan error _reactive-first_ (`isContextExceededError`) di dalam `generateWithFallback`. Jika error terdeteksi, lakukan kompresi/pemotongan payload menggunakan summarizer lalu lakukan _retry_.
- **`src/main/db.ts`**: Migrasi `022_add_model_and_provider_to_conversations` untuk menambahkan kolom `model_id` dan `provider_id` pada tabel `conversations`.
- **`src/main/services/conversation-service.ts`**: Modifikasi `saveMessage` agar menyimpan model dan provider yang sukses memproses pesan.
- **`src/renderer/src/components/chat/MessageActions.tsx` & `useChatHistory.ts`**: Tampilkan model name dan token usage di sebelah bubble chat, serta tag `(Fallback)` jika model pemroses berbeda dengan model aktif di UI.

**Rencana Solusi:**

1. Gunakan pendekatan **Hybrid (Reactive-First + Safety Net)** untuk menangkap error _context limit_ dari fallback provider, memicu kompresi payload secara dinamis, dan melakukan _retry_ satu kali.
2. Tambahkan kolom database dan perbarui service penyimpanan pesan.
3. Tampilkan metadata model usage dan status fallback pada gelembung obrolan asisten di UI.

---

## ISSUE-043: Tool Governor - Git Visibility, Stop Reason, dan False Incomplete Notice

**Status:** ⚙️ SEDANG BERJALAN (perbaikan inti sudah diimplementasikan, menunggu validasi sesi nyata tambahan)

**Session Referensi & Gejala:**

- `8ad8df7a-c2e8-48f5-a484-350dfec47792`
  - Prompt analisis git berakhir dengan pesan salah:
    - `Implementasi yang diminta belum selesai ...`
    - `The agent was stopped after repeated duplicate tool calls and produced no final answer.`
  - Investigasi DB/log menunjukkan run terbaru tidak memakai `terminal_exec`, tetapi berhenti karena **cumulative total tool limit**, lalu salah dilabel `duplicate_loop`.
- Konteks historis terkait:
  - `b106068f-4277-4394-ba40-7c269ce42aa2`
  - `391c7741-a457-48f2-9116-cc3a123af7ba`
  - `03eab014-825c-4810-9958-c9860e382d80`

**Root Cause yang Terkonfirmasi:**

1. `classifyTaskIntent()` menganggap prompt analisis yang mengandung kata seperti `buatkan visualisasi` sebagai mutation task, padahal output yang diminta hanya jawaban chat/diagram, bukan write ke file.
2. `finalizer.ts` menganggap `codebase_analysis` dan `explicit_audit` sebagai task yang wajib write, sehingga false notice `Implementasi yang diminta belum selesai...` muncul walau task read-only.
3. `dispatchToolCalls()` mengembalikan `forceFinalSynthesis: true` untuk beberapa alasan berbeda, tetapi `step-executor.ts` memetakan semuanya menjadi `duplicate_loop`. Akibatnya `total_tool_limit` tampil seperti duplicate loop.
4. Executor prompt menyuruh model memakai native git tools, tetapi `resolveAgentTools()` sebelumnya tidak menambahkan read-only git tools untuk agent executor default. Model akhirnya diarahkan ke tool yang tidak terlihat di request aktual.
5. `gitDiff` dan `gitStatus` terlalu kasar:
   - `gitDiff` hanya mendukung mode default unstaged dan satu `file`
   - tidak ada opsi `staged`, `head`, `stat`, `name-status`
   - output patch besar tidak memberi sinyal truncation/scope guidance
6. `terminal_exec` belum secara aktif mengarahkan ulang command git read-only ke native git tools yang sudah tersedia.

**Perubahan yang Sudah Diimplementasikan:**

- **Intent vs mutation policy**
  - `src/main/agent/runtime/model-routing.ts`
    - `codebase_analysis` sekarang diprioritaskan untuk prompt analisis yang juga meminta visualisasi chat.
    - false positive dari kata `buatkan visualisasi` dikurangi tanpa mengorbankan prompt create/edit file yang eksplisit.
  - `src/main/agent/governor/tool-capability.ts`
    - Tambah helper `requiresWorkspaceMutation(taskType)`.
  - `src/main/agent/runtime/finalizer.ts`
    - Incomplete write notice sekarang hanya muncul untuk `targeted_edit` dan `large_refactor`, bukan untuk `codebase_analysis` / `explicit_audit`.

- **Forced synthesis reason propagation**
  - `src/main/agent/execution/tool-dispatch.ts`
    - Tambah `forcedFinalSynthesisReason` dengan reason eksplisit: `duplicate_loop` atau `total_tool_limit`.
    - Total tool limit kini menghasilkan tool-call records `skipped` agar audit lebih jelas.
  - `src/main/agent/execution/step-executor.ts`
    - `context.stoppedReason` kini mempertahankan `total_tool_limit`, bukan selalu dipaksa ke `duplicate_loop`.
  - `src/main/agent/runtime/helpers.ts`
    - Tambah wrap-up/fallback message untuk `total_tool_limit`.
  - `src/main/agent/runtime/context.ts`
    - Tambah stopped reason baru: `total_tool_limit`.
  - `packages/shared/src/types/ipc.d.ts`
  - `src/renderer/src/hooks/chat/useAgentStreaming.ts`
    - Sinkronisasi union type stopped reason agar renderer tetap aman.

- **Dynamic git tool visibility**
  - `src/main/agent/execution/tools-resolver.ts`
    - Tambah `hasReadOnlyGitIntent(prompt)`.
    - Untuk prompt git-analysis/repo-inspection, executor kini otomatis mendapat read-only native git tools:
      - `gitStatus`, `gitLog`, `gitDiff`, `gitBranch`, `gitRemote`
    - `gitAdd` dan `gitCommit` tetap **tidak** dipaksa muncul; tetap bergantung konfigurasi/permission.
  - `src/main/agent/runtime/preparer.ts`
    - Resolver kini menerima `prompt`.
    - `logAgentRequest()` sekarang mencatat jumlah tool yang benar-benar terkirim (`tools.length`), bukan semua tool registry.
    - Context menyimpan `availableToolNames` untuk enforcement runtime.

- **Prompt/tool alignment**
  - `src/main/services/system-prompt-service.ts`
    - Guidance git dibuat generik: gunakan native git tools yang tersedia di sesi ini.
    - Tambah `buildResolvedToolGuidance()` untuk menyuntik daftar git tools yang benar-benar visible pada run aktif.

- **Native git tool contract**
  - `src/main/tools/git-tools.ts`
    - `gitStatus` sekarang mendukung `paths?: string[]`
    - `gitDiff` sekarang mendukung:
      - `file?: string` (backward-compatible)
      - `paths?: string[]`
      - `scope: 'unstaged' | 'staged' | 'head'`
      - `format: 'patch' | 'stat' | 'name-status'`
    - patch besar ditruncate dengan metadata:
      - `truncated`
      - `originalBytes`
      - `guidance`
    - `head` berarti membandingkan terhadap `HEAD`, sehingga staged + unstaged bisa ter-cover sekaligus.
    - Tambah tool baru:
      - `gitShow` untuk inspeksi commit/revision/history secara native
      - `gitCompare` untuk perbandingan dua ref secara terstruktur (`base`, `target`, `comparisonMode`, `paths`, `format`)

- **Native git enforcement**
  - `src/main/agent/execution/tool-dispatch.ts`
    - `terminal_exec` dengan command seperti `git diff`, `git status`, `git log`, `git branch`, `git remote`, `git show`, `git add`, `git commit` kini diblok dan diarahkan ke native git tool yang sesuai bila tool tersebut tersedia di run aktif.
    - Compare-style `git diff main HEAD -- path` kini diarahkan ke `gitCompare`, bukan `gitDiff`.
    - Jika model mencoba git subcommand via `terminal_exec` tanpa native capability yang visible, runtime kini memaksa agent menyatakan keterbatasan itu secara eksplisit alih-alih fallback ke terminal.

- **Mutation-task verification visibility**
  - `src/main/agent/execution/tools-resolver.ts`
    - Untuk task mutation (`targeted_edit`, `large_refactor`), executor kini otomatis menambahkan subset tool verifikasi git:
      - `gitStatus`, `gitDiff`, `gitCompare`
    - Tujuannya agar agent bisa memverifikasi hasil edit/refactor tanpa harus menyebut kata `git` dulu di prompt user.
  - `src/main/services/system-prompt-service.ts`
    - Guidance run-specific kini menjelaskan kapan memakai `gitDiff`, `gitCompare`, dan `gitShow`.
    - Untuk task mutation, prompt menekankan verifikasi scoped setelah edit, bukan diff seluruh repo.

**Automated Verification yang Sudah Lolos:**

- `bun run test:run src/main/agent/__tests__/search-read-quota.test.ts src/main/agent/__tests__/tool-capability.test.ts src/main/agent/__tests__/agent-tools-resolver.test.ts src/main/agent/__tests__/agent-tool-hygiene.test.ts src/main/agent/__tests__/finalizer.test.ts src/main/agent/__tests__/step-executor.test.ts src/main/tools/__tests__/git-tools.test.ts`
  - Hasil: `7 passed`, `80 passed`
- `bun run typecheck`
  - Hasil: pass
- `bun run build`
  - Hasil: pass

**Regression Tests Baru yang Ditambahkan:**

- Prompt analisis + visualisasi tetap diklasifikasikan sebagai `codebase_analysis`
- Prompt create file eksplisit tetap `targeted_edit`
- `requiresWorkspaceMutation()` hanya true untuk task mutation
- `resolveAgentTools()` menambahkan read-only git tools hanya saat prompt memang butuh git inspection
- `finalizer` tidak lagi menempelkan false incomplete notice pada `codebase_analysis`
- `step-executor` mempertahankan stop reason `total_tool_limit`
- `dispatchToolCalls` memaksa `terminal_exec git ...` berpindah ke native git tool
- `gitStatus(paths)` dan `gitDiff(scope/format/paths)` berjalan sesuai kontrak baru
- `gitShow(ref/format/paths)` dan `gitCompare(base/target/comparisonMode/paths)` berjalan sesuai kontrak native
- task mutation otomatis mendapat tool verifikasi git yang relevan tanpa membuka seluruh set tool inspeksi repo
- output diff besar memberi truncation guidance

**Follow-up Manual Validation yang Masih Disarankan:**

1. Ulangi prompt session `8ad8df7a-c2e8-48f5-a484-350dfec47792`:
   - pastikan tidak ada false notice `Implementasi yang diminta belum selesai...`
   - pastikan jika budget habis, pesan akhir menyebut total tool budget habis, bukan duplicate loop
2. Uji prompt analisis git seperti:
   - `analisa perubahan source code ini dengan git diff dan git status, lalu buatkan visualisasi flow`
   - cek bahwa tool call menggunakan `gitDiff` / `gitStatus`, bukan `terminal_exec`
3. Uji prompt non-git biasa:
   - pastikan executor tidak melihat read-only git tools bila prompt tidak butuh inspeksi repo
4. Jika masih ada session yang berhenti karena budget:
   - audit apakah problem utamanya memang `MAX_TOTAL_TOOL_CALLS_BY_TASK` terlalu ketat untuk beberapa task `codebase_analysis`
   - ini bisa menjadi issue lanjutan tersendiri, terpisah dari labeling/visibility bug yang sudah ditutup di patch ini
5. Uji prompt refactor/edit tanpa kata `git`, misalnya:
   - `refactor semua service ini lalu pastikan perubahan sudah sesuai`
   - cek bahwa executor bisa memakai `gitStatus` / `gitDiff` / `gitCompare` untuk verifikasi pasca-edit tanpa fallback `terminal_exec`

---
