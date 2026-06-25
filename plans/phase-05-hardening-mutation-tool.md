# Phase 05 — Hardening Mutation Tool Execution

Tanggal analisa: 2026-06-25 09:53:39 WIB

Reviewer: GPT-5.5

Status: Selesai

Tanggal selesai: 2026-06-25 10:04:29 WIB

## Ringkasan

Fase ini bertujuan memperkuat eksekusi tool mutasi agar operasi create/edit/delete file-folder berjalan stabil, aman, dan deterministik sebelum fitur artifact persistence, MCP plugin registry, dan workflow PRD yang lebih kompleks diperluas.

Masalah utamanya bukan sekadar menambah tool baru. Source code saat ini sudah punya beberapa filesystem mutation tools, tetapi belum punya layer orchestration yang cukup kuat untuk kasus batch/parallel mutation, folder mutation eksplisit, dan failure isolation saat tool lokal bercampur dengan MCP/web/terminal.

## Evidence Dari Source Code Saat Ini

### 1. Filesystem mutation sudah ada, tapi belum lengkap untuk folder workflow

File terkait: `src/main/tools/filesystem-tools.ts`

Tool yang sudah tersedia:

- `createFile`
- `editFile`
- `patchFile`
- `moveFile`
- `deleteFile`

Catatan:

- `createFile` otomatis membuat parent directory dengan `mkdirSync(dirname(safePath), { recursive: true })`, tetapi tidak ada tool eksplisit untuk `createFolder`.
- `deleteFile` bisa menghapus file atau empty directory, tetapi deskripsinya mengarahkan non-empty directory ke `terminal_exec` dengan `rm -rf`.
- Untuk workflow agent, ini kurang ideal karena operasi folder seharusnya punya guard sendiri, bukan jatuh ke shell destructive command.

Risiko:

- Model bisa memakai terminal untuk delete folder karena tool native belum mencukupi.
- Delete folder non-empty menjadi terlalu riskan jika lewat shell.
- User intent seperti “buat folder struktur modul X” tidak punya tool folder yang eksplisit dan mudah diaudit.

### 2. Parallel dispatch sudah ada, tapi belum jelas sequencing untuk mutasi path yang saling bergantung

File terkait: `src/main/agent/execution/tool-dispatch.ts`

Evidence:

- Ada helper `runConcurrentCapped()` yang menjalankan task dengan `Promise.allSettled`.
- Ada limit parallel read/web:
  - `MAX_CONCURRENT_READ = 8`
  - `MAX_CONCURRENT_WEB = 3`
- Ada write budget:
  - `WRITE_OPS_PER_FILE_LIMIT = 4`
  - `WRITE_TOOL_NAMES = new Set(['patchFile', 'editFile', 'createFile'])`

Catatan:

- Guard budget write per file sudah ada, tetapi belum cukup untuk ordering antar operasi.
- Jika model mengeluarkan batch paralel seperti `createFile(A)` lalu `patchFile(A)` atau `createFolder(dir)` lalu `createFile(dir/a.ts)`, eksekusi perlu deterministic.
- Parallel write/delete ke path yang sama atau parent-child path harus diserialisasi.

Risiko:

- Race condition antar write.
- Tool result sukses/gagal bergantung timing, bukan kontrak.
- Batch mutasi sebagian sukses dan sebagian gagal tanpa preflight yang jelas.

### 3. Tool category permission sudah ada, tapi folder delete masih butuh kategori/UX yang lebih jelas

File terkait: `src/main/tools/tool-categories.ts`

Evidence:

- `createFile`, `editFile`, `patchFile`, `moveFile` masuk kategori `write`.
- `deleteFile` masuk kategori `delete`.
- Permission categories sudah mengenal `read`, `write`, `terminal`, `delete`, `web`, `mcp`.

Catatan:

- Ini fondasi bagus untuk approval.
- Jika ditambah `createFolder`, harus masuk `write`.
- Jika ditambah `deleteFolder`, harus masuk `delete`.
- Deskripsi approval perlu jelas membedakan delete file, delete empty folder, dan delete recursive folder.

Risiko:

- User approval terlalu generik untuk operasi destructive.
- Folder recursive delete tidak boleh disamakan dengan file delete biasa.

### 4. PRD berikutnya akan menekan reliability mutation layer

File terkait: `PRD.md`

Evidence dari PRD:

- Next stage mengarah ke Artifact Persistence, Library, dan Side-by-Side Workspace.
- Artifact persistence akan butuh create/write/read/delete artifact file.
- MCP plugin-ready architecture juga akan menambah kompleksitas tool ecosystem.

Catatan:

- Sebelum artifact/MCP diperluas, mutation layer harus stabil.
- Kalau tidak, bug di operasi filesystem akan terasa sebagai bug agent, bug artifact, atau bug plugin.

## Problem Statement

Agent perlu bisa menjalankan operasi mutasi lokal dengan kontrak yang kuat:

- create folder
- create file
- edit file
- patch file
- move/rename file atau folder
- delete file
- delete folder kosong maupun non-empty dengan guard eksplisit
- menjalankan batch mutation tanpa race
- tetap aman saat batch mutation bercampur dengan read/web/MCP tool calls

Targetnya bukan membuat agent lebih “bebas”, tetapi membuat agent lebih deterministic dan auditable.

## Prinsip Solusi

### 1. Native tool lebih diutamakan daripada terminal untuk filesystem mutation

Operasi filesystem yang umum harus punya native tool. Terminal hanya dipakai untuk kasus yang memang tidak bisa diwakili tool native.

Contoh:

- Buat folder: `createFolder`, bukan `terminal_exec mkdir`.
- Hapus folder: `deleteFolder`, bukan `terminal_exec rm -rf`.
- Rename/move: `moveFile`, bukan `mv`.

### 2. Mutasi harus punya preflight sebelum execute

Sebelum write/delete batch berjalan, sistem perlu validasi:

- path berada di dalam project root
- parent path valid
- create target belum ada
- edit/patch target sudah ada
- delete target ada
- `old_str` atau `anchor_str` match untuk patch
- folder delete recursive butuh argumen eksplisit

Preflight tidak harus menjadi tool terpisah untuk model. Bisa menjadi internal stage di dispatcher.

### 3. Write/delete harus diurutkan berdasarkan path dependency

Parallel read tetap boleh. Parallel write hanya aman jika path tidak saling bergantung.

Rule awal:

- Same exact path: serial.
- Parent-child path: serial.
- Different independent path: bisa diparalelkan nanti jika sudah ada dependency graph per path; untuk hardening awal, local mutation diserialisasi dulu agar aman.
- Delete harus jalan setelah write yang menarget subtree sama selesai atau diblokir.
- Move harus dianggap menyentuh source dan destination.

### 4. Tool result harus konsisten dan machine-readable

Setiap mutation tool sebaiknya mengembalikan bentuk umum:

```json
{
  "success": true,
  "operation": "createFile",
  "path": "...",
  "changed": true,
  "beforeExists": false,
  "afterExists": true
}
```

Untuk failure:

```json
{
  "success": false,
  "operation": "patchFile",
  "path": "...",
  "error": "...",
  "changed": false
}
```

Ini akan membantu final response, tool timeline, artifact tracking, dan future rollback/transaction log.

### 5. MCP/web harus diisolasi dari mutasi lokal

MCP dan web tool calls boleh parallel, tetapi failure-nya tidak boleh merusak batch mutasi lokal.

Rule awal:

- Read/web/MCP boleh jalan parallel dengan cap.
- Mutation batch harus punya sequencing sendiri.
- Jika mutation bergantung pada MCP result, model harus melakukan turn berikutnya setelah MCP result tersedia, bukan mencampur dependency dalam satu batch.

## Target Implementasi

### A. Tambah folder mutation tools

Tambahkan tool:

- `createFolder`
- `deleteFolder`

Kontrak `createFolder`:

- Membuat directory di dalam project.
- Argumen:
  - `path`
  - `recursive?: boolean` default `true`
- Jika folder sudah ada, return success dengan `changed: false`, bukan error keras.
- Jika path existing file, return error.

Kontrak `deleteFolder`:

- Menghapus folder di dalam project.
- Argumen:
  - `path`
  - `recursive?: boolean` default `false`
- Jika folder tidak ada, return error atau `changed: false` tergantung keputusan UX.
- Jika folder non-empty dan `recursive` false, return error yang jelas.
- Jika `recursive` true, kategori permission harus `delete`.

### B. Tambah mutation planner internal di dispatcher

Tambahkan internal helper di `tool-dispatch.ts`, misalnya:

- `classifyMutationToolCall()`
- `getMutationPathTouches()`
- `groupMutationCallsByPathDependency()`
- `runMutationCallsSequenced()`

Tujuan:

- Same-path dan parent-child mutation tidak dieksekusi parallel.
- Independent mutation tetap bisa parallel.
- Read/web/MCP cap tetap dipertahankan.

### C. Preflight mutation batch

Tambahkan preflight minimal:

- resolve safe path
- detect exists/not exists
- detect file/folder type
- patch match count untuk `patchFile`
- parent directory valid
- delete folder recursive flag

Preflight bisa dimulai dari helper di `filesystem-tools.ts`, lalu dipanggil di handler. Untuk batch-level dependency, dispatcher bisa pre-classify path touches dulu.

### D. Atomic-ish writes

Ubah write path agar lebih aman:

- `editFile`: write temp file di directory sama, lalu rename.
- `createFile`: tulis temp file lalu rename jika target belum ada.
- `patchFile`: baca original, patch in-memory, tulis temp, rename.

Catatan:

- Ini bukan transaksi filesystem penuh, tapi cukup mengurangi risiko file corrupt.
- Harus hati-hati dengan permission dan cross-device rename. Karena temp file di directory sama, rename harus aman.

### E. Mutation result normalization

Tambahkan helper:

- `buildMutationSuccessResult()`
- `buildMutationErrorResult()`

Semua mutation tool mengembalikan shape seragam:

- `success`
- `operation`
- `path`
- `changed`
- `beforeExists`
- `afterExists`
- optional `details`
- optional `error`

### F. Permission description update

Update `describeToolAction()`:

- `createFolder`: `Create folder: path`
- `deleteFolder`: `Delete folder: path`
- `moveFile`: `Move source -> destination`
- `deleteFile`: `Delete file or empty directory: path`

Tujuan:

- Approval dialog lebih jelas.
- User bisa membedakan write biasa dan destructive action.

## Test Plan

### Unit tests filesystem tools

- `createFolder` membuat folder baru.
- `createFolder` pada folder existing return `changed: false`.
- `createFolder` pada existing file return error.
- `deleteFolder` empty folder berhasil.
- `deleteFolder` non-empty tanpa `recursive` return error.
- `deleteFolder` non-empty dengan `recursive` berhasil.
- Path traversal tetap ditolak.
- Symlink escape tetap ditolak.

### Unit tests mutation sequencing

- `createFile(A)` dan `patchFile(A)` dalam satu batch dieksekusi serial.
- `createFolder(dir)` dan `createFile(dir/a.ts)` serial.
- `patchFile(A)` dan `patchFile(B)` independent boleh parallel.
- `deleteFolder(dir)` dan `createFile(dir/a.ts)` tidak boleh race.
- `moveFile(A, B)` dianggap menyentuh A dan B.

### Regression tests existing behavior

- `readFile`, `grepFile`, `searchCode` tetap tidak berubah.
- Bounded file analysis tetap hanya expose read tools.
- Terminal hard-block untuk `cat/grep/sed/head/tail/find/ls` tetap berlaku untuk analisa.
- Git native translation tetap berjalan.

### Integration-ish tests

- Prompt: “buat folder feature auth dan file index.ts di dalamnya”.
  - Expected: `createFolder` lalu `createFile`, bukan terminal.
- Prompt: “hapus folder kosong temp”.
  - Expected: `deleteFolder` atau `deleteFile` empty dir dengan permission delete.
- Prompt: “hapus folder dist beserta isinya”.
  - Expected: `deleteFolder({ recursive: true })` dengan approval delete jelas, bukan `terminal_exec rm -rf`.

## Acceptance Criteria

- Agent tidak perlu memakai terminal untuk create/delete folder umum.
- Mutasi same-path dan parent-child tidak dieksekusi parallel.
- Mutation result shape konsisten dan bisa dipakai untuk final response.
- Recursive delete punya tool native dan approval yang eksplisit.
- Test filesystem mutation dan sequencing pass.
- Tidak ada regresi pada bounded file analysis, rich preview, atau git/native read flow.

## Risiko dan Mitigasi

### Risiko: terlalu banyak guard membuat agent lambat

Mitigasi:

- Guard hanya untuk mutation tools.
- Read tools tetap parallel seperti sekarang.
- Independent mutation parallel ditunda sampai ada dependency graph per path yang lebih matang.

### Risiko: createFolder idempotent membingungkan model

Mitigasi:

- Return `success: true`, `changed: false`, dan message eksplisit bahwa folder sudah ada.
- Final response bisa bilang “folder sudah tersedia”.

### Risiko: recursive delete terlalu powerful

Mitigasi:

- Kategori `delete`.
- Approval text harus menampilkan path dan recursive flag.
- Tetap enforce project-root safety.
- Pertimbangkan block default untuk folder seperti `.git`, `node_modules`, atau project root kecuali approval khusus di masa depan.

## Rekomendasi Urutan Eksekusi

1. Tambah result helper dan normalize mutation result untuk tool existing.
2. Tambah `createFolder` dan `deleteFolder`.
3. Update `tool-categories.ts` dan prompt/tool definitions.
4. Tambah sequencing helper di `tool-dispatch.ts`.
5. Tambah tests filesystem tools.
6. Tambah tests dispatcher sequencing.
7. Manual test via app dengan prompt create/edit/delete folder-file.

## Kesimpulan Review GPT-5.5

Optimasi berikutnya sebaiknya fokus pada mutation reliability layer. Ini lebih penting daripada langsung masuk ke artifact persistence atau MCP plugin registry, karena kedua fitur itu akan bergantung pada filesystem mutation yang aman dan deterministik.

Fondasi saat ini sudah cukup bagus untuk read/search/write sederhana, tetapi belum cukup kuat untuk workflow PRD yang membutuhkan banyak operasi file-folder dan potensi parallel tool calls. Dengan menambah folder tools eksplisit, preflight, sequencing per path, atomic-ish write, dan result shape konsisten, agent akan lebih bisa dipercaya untuk menjalankan task implementasi nyata tanpa race, loop, atau fallback terminal yang terlalu riskan.

## Implementasi Selesai

Perubahan yang sudah diterapkan:

- Menambahkan native folder mutation tools:
  - `createFolder`
  - `deleteFolder`
- Mengubah guidance agar agent memakai native folder tools, bukan `terminal_exec mkdir` atau `terminal_exec rm -rf` untuk operasi folder project yang normal.
- Menambahkan result shape mutation yang konsisten untuk tool mutasi:
  - `success`
  - `operation`
  - `path`
  - `changed`
  - `beforeExists`
  - `afterExists`
  - `error` jika gagal
- Mengubah `createFile`, `editFile`, dan `patchFile` agar memakai atomic-ish write melalui temp file lalu rename.
- Menambahkan guard delete untuk path project root dan `.git`.
- Menambahkan `deleteFolder({ recursive: true })` sebagai jalur native untuk folder non-empty.
- Menambahkan permission category dan approval description untuk:
  - `createFolder`
  - `deleteFolder`
  - `moveFile`
  - `deleteFile`
- Menambahkan migration `028_ensure_folder_mutation_tools` agar agent existing mendapat tool mutation folder setelah restart app.
- Mengeksplisitkan policy dispatcher bahwa local mutation tools tidak masuk parallel batch.

Verifikasi:

```txt
bun run test:run src/main/tools/__tests__/filesystem-tools.test.ts src/main/agent/__tests__/agent-tools-resolver.test.ts src/main/agent/__tests__/agent-tool-hygiene.test.ts

Test Files  3 passed (3)
Tests       107 passed (107)

npm run typecheck
typecheck:node passed
typecheck:web passed
```

Catatan lanjutan:

- Mutasi local saat ini diserialisasi untuk menghindari race. Independent mutation parallel bisa dipertimbangkan nanti jika sudah ada dependency graph per path yang lebih matang.
- Preflight batch khusus belum dipisah menjadi stage tersendiri; validasi saat ini berada di handler masing-masing tool dan sequencing dispatcher. Ini cukup untuk hardening awal, tetapi bisa dinaikkan menjadi `mutation preflight planner` di fase berikutnya jika artifact workflow makin kompleks.

## Tambahan Selesai — Greenfield Scaffold Tool Budget

Tanggal selesai tambahan: 2026-06-25 10:45:44 WIB

Reviewer: GPT-5.5

Status tambahan: Selesai

### Problem

Uji session `67b44fda-32a1-40dd-87d6-d9ae6de41fed` menunjukkan task scaffold project dari PRD bisa mencapai batas maksimum `50/50` tool steps. Evidence dari DB menunjukkan mayoritas pemborosan berasal dari pola:

- `createFile` dipanggil satu per satu untuk banyak file.
- `terminal_exec` memakan durasi paling besar, terutama untuk build/check yang timeout atau berulang.
- Final response masih bisa terlihat seolah pekerjaan selesai walau runtime berhenti karena max steps.

### Solusi Yang Diimplementasikan

- Menambahkan batch mutation tools:
  - `createFolders`
  - `createFiles`
- Menambahkan routing task baru:
  - `greenfield_scaffold`
  - kuota read/search lebih kecil (`8`)
  - total tool call cap khusus (`20`)
  - tier rekomendasi `powerful`
- Mengekspos batch scaffold tools secara dinamis untuk task `greenfield_scaffold`, termasuk native git verification tools.
- Menambahkan migrasi DB `029_ensure_batch_scaffold_tools` agar database yang sudah pernah menjalankan migration lama tetap mendapat tool baru.
- Menambahkan prompt guidance supaya PRD/scaffold memakai `createFolders` dan `createFiles`, bukan satu file per tool call.
- Menambahkan guard retry terminal:
  - command build/check yang satu family dengan terminal command yang sudah timeout akan di-skip.
  - agent diarahkan menyimpulkan timeout dari evidence yang ada, bukan mengulang command.
- Memperkuat finalizer max-step:
  - jika mutation task berhenti karena `max_steps`, response diberi warning bahwa hasil belum sepenuhnya selesai/terverifikasi.
  - model juga diberi instruksi wrap-up agar tidak mengklaim app fully working tanpa build/test sukses.
- Menambahkan compaction argumen DB untuk `createFiles` agar isi file besar tidak disimpan mentah di `tool_args`.

### Verifikasi

Command yang dijalankan:

```bash
bun run test:run src/main/tools/__tests__/filesystem-tools.test.ts src/main/agent/__tests__/agent-tools-resolver.test.ts src/main/agent/__tests__/search-read-quota.test.ts src/main/agent/__tests__/agent-tool-hygiene.test.ts src/main/agent/__tests__/runtime-helpers.test.ts src/main/agent/__tests__/finalizer.test.ts
npm run typecheck
```

Hasil:

- 6 test files passed.
- 136 tests passed.
- `npm run typecheck` passed.

### Dampak Yang Diharapkan

Untuk task scaffold dari PRD, pola ideal berubah dari puluhan `createFile` menjadi:

- 0-2 read/search untuk memahami scope.
- 1 `createFolders` untuk struktur direktori.
- 1-3 `createFiles` untuk file batch.
- 1-2 terminal/git verification jika diperlukan.

Dengan ini task scaffold besar tidak otomatis aman sempurna, tetapi risiko mentok `50/50` karena one-file-one-tool-call dan retry terminal timeout turun signifikan.

## Tambahan Selesai — Terminal Timeout Governor

Tanggal selesai tambahan: 2026-06-25 11:41:07 WIB

Reviewer: GPT-5.5

Status tambahan: Selesai

### Problem

Audit session `8021dc9d-78be-44d2-a892-57168b724b96` menunjukkan durasi sekitar 19 menit, dengan sekitar 10 menit habis di terminal tools. Penyebab utamanya:

- `terminal_exec` yang `timedOut=true` tetap tersimpan sebagai status `completed`.
- Model mencoba ulang family command yang sama dengan variasi kosmetik:
  - `head/tail`
  - `echo EXIT`
  - `npx` vs `node_modules/.bin`
  - beberapa variasi `tsc`
- `terminal_read_output` dipanggil segera setelah `terminal_exec`, padahal `terminal_exec` sudah mengembalikan output/prompt state.

### Solusi Yang Diimplementasikan

- Mengubah status classifier tool:
  - `timedOut=true` menjadi `failed`.
  - `success=false` menjadi `failed`.
  - `skipped=true` tetap `skipped`.
- Memperkuat normalisasi terminal command family:
  - `npm install`/`pnpm install`/`yarn install` menjadi `package_install`.
  - `vitest`/`jest`/`npm test` menjadi `test_runner`.
  - `tsc`/`npm run typecheck`/`npm run build` menjadi `typescript_or_build_check`.
  - `eslint`/`npm run lint` menjadi `lint_check`.
  - variasi `cd`, `2>&1`, `head/tail`, `echo EXIT`, `npx`, dan `node_modules/.bin` dinormalisasi.
- Jika family terminal command sudah timeout dalam run yang sama:
  - call berikutnya di-skip.
  - runtime memaksa final synthesis agar agent berhenti memutar variasi command.
- Jika `terminal_exec` timeout:
  - runtime juga memaksa final synthesis.
- `terminal_read_output` tidak lagi masuk parallel batch.
- `terminal_read_output` langsung setelah `terminal_exec` diblokir dengan reason `terminal_read_after_exec_blocked`.
- Timeout command verifikasi umum di-cap:
  - test/build/typecheck/lint maksimal `30_000 ms`.
  - package install maksimal `120_000 ms`.
- Prompt guidance dan deskripsi tool diperkuat agar model tidak retry command timeout dengan variasi kosmetik.

### Verifikasi

Command yang dijalankan:

```bash
bun run test:run src/main/agent/__tests__/agent-tool-hygiene.test.ts src/main/agent/__tests__/agent-tools-resolver.test.ts src/main/agent/__tests__/search-read-quota.test.ts src/main/agent/__tests__/runtime-helpers.test.ts src/main/agent/__tests__/finalizer.test.ts src/main/tools/__tests__/filesystem-tools.test.ts
npm run typecheck
```

Hasil:

- 6 test files passed.
- 139 tests passed.
- `npm run typecheck` passed.

### Dampak Yang Diharapkan

Untuk kasus seperti session `8021dc9d-78be-44d2-a892-57168b724b96`, runtime tidak lagi membiarkan beberapa variasi `tsc`/`vitest` timeout berulang selama puluhan sampai ratusan detik. Setelah satu timeout family verifikasi, agent diarahkan berhenti dan menyatakan bahwa verifikasi timeout, bukan terus mencoba command kosmetik lain.

## Tambahan Selesai — Manual Prompt & Pseudo Tool Output Hygiene

Tanggal selesai tambahan: 2026-06-25 12:17:59 WIB

Reviewer: GPT-5.5

Status tambahan: Selesai

### Problem

Audit session `8e3a601c-3e25-45d0-b221-bf315ab0b7f8` menunjukkan dua masalah:

- `terminal_exec` untuk `create-next-app` menunggu prompt `Ok to proceed? (y)`, tetapi handler baru selesai setelah timeout 30 detik.
- Assistant kemudian menulis pseudo tool call mentah ke user:
  - `<tool_call>`
  - `<function=terminal_send_input>`
  - `<parameter=data>y</parameter>`

Ini berbahaya karena user melihat seolah tool akan dipanggil, padahal itu hanya teks biasa yang tidak dieksekusi runtime.

### Solusi Yang Diimplementasikan

- Memperluas deteksi manual prompt terminal:
  - `Ok to proceed? (y)`
  - `Proceed? (yes)`
  - prompt `(y/n)` yang umum.
- `terminal_exec` sekarang membaca prompt manual dari `session.buffer`, bukan hanya `outputBuffer` baru.
- Jika terminal menunggu manual input:
  - result mengembalikan `waitingForManualInput: true`.
  - result tidak lagi dianggap timeout murni.
  - agent diarahkan untuk memakai `terminal_send_input` sebagai tool call nyata jika tersedia, bukan menulis pseudo markup.
- Menambahkan `sanitizeAssistantOutput()`:
  - pseudo visual markup tetap dipulihkan menjadi fenced Mermaid/chart.
  - pseudo non-visual tool markup seperti `terminal_send_input` dihapus dari final assistant output.
- Finalizer dan conversation persistence sekarang memakai sanitizer yang sama agar streaming final response dan history sama-sama bersih.
- System prompt diperjelas:
  - jangan tulis pseudo tool-call XML/markup.
  - jika terminal menunggu konfirmasi dan tool nyata tersedia, panggil tool sebenarnya; jika tidak, beri tahu user bahwa terminal menunggu konfirmasi manual.

### Verifikasi

Command yang dijalankan:

```bash
bun run test:run src/main/agent/__tests__/agent-tool-hygiene.test.ts src/main/agent/__tests__/agent-tools-resolver.test.ts src/main/agent/__tests__/search-read-quota.test.ts src/main/agent/__tests__/runtime-helpers.test.ts src/main/agent/__tests__/finalizer.test.ts src/main/tools/__tests__/filesystem-tools.test.ts packages/shared/src/__tests__/assistant-output-sanitizer.test.ts src/main/tools/terminal/__tests__/terminal-output-parser.test.ts
npm run typecheck
```

Hasil:

- 8 test files passed.
- 143 tests passed.
- `npm run typecheck` passed.

### Dampak Yang Diharapkan

Untuk kasus `create-next-app` yang meminta konfirmasi, agent tidak lagi menunggu 30 detik sebelum sadar terminal butuh input. Jika model tetap mencoba menulis pseudo tool call sebagai teks, output final akan dibersihkan sehingga markup internal tidak bocor ke UI/user.

## Tambahan Selesai — Scaffold Conflict & Shell Mutation Guard

Tanggal selesai tambahan: 2026-06-25 15:33:56 WIB

Reviewer: GPT-5.5

Status tambahan: Selesai

### Problem

Audit lanjutan session `8e3a601c-3e25-45d0-b221-bf315ab0b7f8` menunjukkan flow makin tidak stabil:

- `create-next-app` mengeluarkan pesan konflik folder:
  - `The directory ... contains files that could conflict`
  - `.workspace/`
  - `src/`, `prisma/`, `tests/`, `public/`, dll.
- Karena sentinel shell hilang/corrupt, terminal handler menyimpan hasil itu sebagai `success: true`.
- Agent lalu membersihkan folder lewat `terminal_exec rm -rf`, termasuk `.workspace`.
- Setelah itu terminal state menjadi semakin kacau dan command berikutnya seperti `ls -la` bisa timeout/terpecah.

### Solusi Yang Diimplementasikan

- Menambahkan `inferTerminalFailureFromOutput()` di terminal output parser.
- Output scaffold conflict sekarang diubah menjadi failure eksplisit:
  - `failureKind: scaffold_directory_conflict`
  - `success: false`
  - `exitCode: 1`
- Output invalid scaffold project name juga dideteksi:
  - `failureKind: scaffold_invalid_project_name`
- Jika `terminal_exec` mengembalikan `failureKind` dengan prefix `scaffold_`, dispatcher memaksa final synthesis agar agent tidak lanjut menghapus folder konflik secara impulsif.
- Menambahkan guard runtime untuk memblokir filesystem mutation via terminal saat native filesystem tools tersedia:
  - `rm`
  - `mv`
  - `cp`
  - `mkdir`
  - `rmdir`
- Agent diarahkan memakai native tools seperti `deleteFolder`, `deleteFile`, `moveFile`, `createFolder`, `createFiles`, dan `patchFile`.

### Verifikasi

Command yang dijalankan:

```bash
bun run test:run src/main/agent/__tests__/agent-tool-hygiene.test.ts src/main/agent/__tests__/agent-tools-resolver.test.ts src/main/agent/__tests__/search-read-quota.test.ts src/main/agent/__tests__/runtime-helpers.test.ts src/main/agent/__tests__/finalizer.test.ts src/main/tools/__tests__/filesystem-tools.test.ts packages/shared/src/__tests__/assistant-output-sanitizer.test.ts src/main/tools/terminal/__tests__/terminal-output-parser.test.ts
npm run typecheck
```

Hasil:

- 8 test files passed.
- 146 tests passed.
- `npm run typecheck` passed.

### Dampak Yang Diharapkan

Untuk flow scaffold seperti `create-next-app` pada folder non-empty, runtime tidak lagi salah membaca output konflik sebagai sukses dan tidak lagi membiarkan agent menjalankan cleanup destructive via shell. Agent harus berhenti, menjelaskan konflik, atau memakai native filesystem tools dengan hasil yang lebih deterministik.
