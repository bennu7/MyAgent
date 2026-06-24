# Issue 01: Batasan Tool untuk Analisa File Terarah

## Metadata Analisa

- Analis: GPT-5.5
- Tanggal analisa: 2026-06-24
- Jam analisa: 15:59 WIB
- Scope: Runtime agent, budgeting tool, routing tool, dan fallback terminal untuk prompt analisa kecil yang sudah menyebut file secara eksplisit.
- Status: [x] Done 2026-06-24 by GPT-5.5 16:30 WIB

## Ringkasan

Prompt analisa kecil yang sudah menyebut satu atau beberapa file secara eksplisit masih bisa melebar menjadi terlalu banyak tool call ketika riwayat chat sudah panjang. Runtime saat ini sudah membatasi kerusakan setelah tool call diminta model, tetapi belum cukup menyempitkan scope dari awal sebelum tool diekspos ke model.

Perilaku yang diharapkan untuk prompt seperti "analisa dua file ini dan jawab apakah value tertentu static" adalah inspeksi yang terbatas:

- Baca file yang disebut eksplisit oleh user.
- Opsional jalankan satu pass kecil `grepFile` atau `readFileLines` untuk bukti nomor baris.
- Susun jawaban akhir.
- Jangan inspeksi file lain kecuali user minta trace dependency.
- Jangan pakai terminal command sebagai fallback untuk analisa file.

## Evidence Saat Ini

Analisa saat ini membandingkan chat dengan riwayat panjang melawan dua chat baru yang memakai prompt sejenis. Session ID hanya dipakai sebagai evidence sementara dan tidak boleh menjadi identitas utama issue, karena session bisa hilang atau terhapus.

Perilaku yang teramati:

- Chat dengan riwayat panjang dan compaction: 24 tool call, 7 skipped, 9 `terminal_exec`.
- Chat baru memakai DeepSeek: 8 tool call, 4 skipped, 0 `terminal_exec`.
- Chat baru memakai Mimo: 6 tool call, 2 skipped, 0 `terminal_exec`.

Temuan penting: run Mimo di chat baru tidak lebih buruk daripada run DeepSeek di chat baru. Perilaku runaway lebih kuat dipengaruhi oleh riwayat chat panjang, konteks compaction, dan celah fallback terminal, bukan oleh satu model tertentu saja.

## Problem

Runtime memperlakukan kata "analisa" sebagai sinyal `codebase_analysis` yang luas, walaupun user sudah memberikan target file eksplisit. Akibatnya pertanyaan kecil dengan scope jelas mendapat budget eksplorasi dan permukaan tool yang terlalu besar.

Ketika model punya konteks lama tentang area terkait seperti auth, login, localStorage, JWT, API dashboard, atau service, model bisa menafsirkan prompt kecil sebagai lanjutan investigasi besar. Setelah dua file target sudah dibaca, model tetap bisa memanggil `grepFile`, `searchCode`, atau membaca service tambahan.

Saat call filesystem read/search mulai di-skip, `terminal_exec` masih bisa digunakan untuk `cat`, `grep`, atau `sed`. Ini membuat terminal menjadi jalur bypass terhadap quota filesystem tool.

## Case Problem Complex

User menanyakan pertanyaan yang sebenarnya bounded:

```text
analisa apakah login page angular ini @[src/app/components/login/login.component.html]
dan @[src/app/components/login/login.component.ts] ini role nya static adalah dpp?
```

Analisa yang benar hanya butuh dua file target tersebut. Tetapi pada chat panjang, model bisa membawa konteks sebelumnya soal auth dan user storage. Karena prompt memakai frasa seperti "lanjut analisa", model bisa menganggap task ini sebagai lanjutan investigasi auth yang lebih luas.

Alur yang tidak ideal:

- Baca dua file login eksplisit.
- Re-read region yang sama lewat `readFileLines`.
- Search dua file yang sama dengan `grepFile`.
- Search service untuk `login()`.
- Baca `authentication.service.ts`.
- Lanjut grep tambahan setelah warning skip.
- Pakai `terminal_exec` dengan `cat`, `grep`, dan `sed` setelah filesystem tool di-skip.

Dampaknya:

- Tool call terbuang.
- Jumlah skipped call di UI meningkat.
- Latency naik.
- Context makin bising.
- Risiko terminal timeout atau terminal berada di state yang stale.
- Jawaban akhir bisa saja benar, tetapi execution path menjadi boros dan rapuh.

## Root Cause Analysis

1. Klasifikasi task terlalu luas.

   Classifier memetakan keyword analisa seperti "analisa" ke `codebase_analysis` walaupun prompt punya file mention eksplisit. Ini memberi run quota yang lebih besar dari kebutuhan.

2. File mention eksplisit belum menjadi scope constraint utama.

   Target `@[path]` seharusnya membentuk target ledger yang bounded untuk run tersebut. Setelah semua file target eksplisit selesai diinspeksi penuh, runtime harus lebih kuat mendorong synthesis.

3. Tool exposure belum cukup mengikuti intent.

   Pertanyaan read-only untuk dua file tidak butuh `terminal_exec`, `searchCode`, `listFiles`, atau `getProjectTree` secara default.

4. Fallback terminal belum dijaga keras.

   System prompt sudah melarang terminal untuk analisa file, tetapi enforcement runtime masih mengizinkan command shell pembaca file.

5. History dan compaction bisa membiaskan model.

   Chat panjang memang menyimpan konteks berguna, tetapi juga bisa membuat prompt kecil terlihat seperti lanjutan investigasi sebelumnya. Runtime butuh rule yang lebih tegas: target eksplisit dari prompt terbaru harus menang.

## Solusi yang Diusulkan

Tambahkan mode bounded file analysis untuk prompt yang menyebut sedikit file secara eksplisit dan tidak meminta edit, review arsitektur luas, trace dependency, atau audit seluruh codebase.

### 1. Tambah intent bounded file analysis

Tambahkan cabang klasifikasi task sebelum `codebase_analysis`:

- Deteksi file mention eksplisit dari format `@[path]`.
- Deteksi file path biasa seperti `src/app/foo.ts`.
- Jika ada 1 sampai 3 file eksplisit dan tidak ada broad-scope keyword, klasifikasikan sebagai bounded file analysis atau tetap `simple_question` dengan scoped read budget.

Perilaku runtime yang disarankan:

- `maxSearchQuota = jumlahFileEksplisit + 2`
- `maxTotalToolCalls = jumlahFileEksplisit + 4`
- Recommended tier bisa tetap fast/standard tergantung model dan ukuran file.

### 2. Pre-seed target coverage dari file eksplisit

Sebelum model call pertama, masukkan file target eksplisit ke target coverage ledger:

- obligation: `required`
- source: `explicit_prompt`
- priority: `high`
- status: `discovered`

Ketika `readFile` mengembalikan full content untuk setiap target, tandai sebagai inspected. Jika semua required target sudah inspected, redundant read/search berikutnya harus mendorong synthesis, bukan eksplorasi tambahan.

### 3. Scope visible tools berdasarkan task

Untuk bounded file analysis, expose hanya tool yang dibutuhkan:

- `readFile`
- `readFileLines`
- `grepFile`

Sembunyikan atau disable secara default:

- `terminal_exec`
- `searchCode`
- `listFiles`
- `getProjectTree`
- write tools
- web tools

Tool tambahan boleh dibuka hanya jika user eksplisit meminta trace import, search usage, inspect service terkait, atau modifikasi file.

### 4. Hard-block command terminal untuk analisa file

Pada dispatch `terminal_exec`, block shell command yang dipakai untuk analisa file ketika filesystem tools tersedia:

- `cat`
- `grep`
- `rg`
- `sed`
- `awk`
- `head`
- `tail`
- `find`
- `ls`

Blocked result harus mengarahkan model untuk memakai hasil filesystem tool yang sudah ada atau langsung menyusun jawaban. Ini tidak boleh hanya bergantung pada instruksi system prompt.

### 5. Force synthesis setelah bounded read yang redundant

Jika semua file target eksplisit sudah inspected dan model meminta overlapping read/search lagi untuk file yang sama, return skip result dan paksa final synthesis setelah threshold kecil.

Ini mencegah pola:

```text
readFile -> readFileLines skipped -> grepFile -> grepFile skipped -> terminal_exec
```

## Expected Behavior

Untuk prompt dua file, eksekusi ideal:

```text
1. readFile target A
2. readFile target B
3. optional grepFile target A/B untuk bukti line
4. final answer
```

Range yang diharapkan:

- Total tool call: 2 sampai 4.
- Skipped call: 0 sampai 1.
- `terminal_exec`: 0.

## Acceptance Criteria

- Prompt dengan dua file mention eksplisit tidak mengekspos `terminal_exec` kecuali user meminta shell execution.
- Runtime tidak memanggil `searchCode`, `listFiles`, atau `getProjectTree` untuk bounded file analysis secara default.
- Full-file read membuat overlapping `readFileLines` redundant dan tidak boleh memicu eksplorasi lanjutan.
- Jika semua target eksplisit sudah inspected, repeated read/search memaksa synthesis.
- Riwayat chat panjang tidak memperluas prompt bounded menjadi broad codebase analysis kecuali user eksplisit meminta tracing yang lebih luas.
- Chat baru dan chat panjang harus punya jumlah tool call yang mirip untuk prompt bounded yang sama.

## Test Plan

Tambah unit test untuk klasifikasi task:

- Prompt dengan dua `@[file]` mention menjadi bounded file analysis.
- Prompt dengan dua file plus "trace dependencies" boleh expand.
- Prompt dengan "review architecture of folder" tetap codebase analysis.
- Prompt dengan "ubah/perbaiki" tetap edit task.

Tambah test runtime/governor:

- File target eksplisit di-pre-seed ke target coverage.
- Membaca semua target eksplisit menandai target sebagai inspected.
- `readFileLines` redundant setelah full `readFile` di-skip.
- Repeated redundant call setelah semua target inspected memaksa synthesis.
- `terminal_exec cat/grep/sed` diblok untuk bounded file analysis.

Tambah regression test:

- Prompt bounded yang sama di konteks chat panjang tetap berada dalam budget kecil.
- Prompt bounded yang sama di model berbeda tidak melewati bounded budget.
- User yang eksplisit meminta inspect service terkait tetap bisa expand melewati dua file.

## Catatan

Tujuannya bukan menghilangkan kemampuan agent untuk eksplorasi. Tujuannya adalah membuat scope eksplisit dari user menjadi otoritatif. Jika user menyebut dua file, runtime harus memperlakukan dua file itu sebagai boundary task, kecuali prompt dengan jelas meminta dependency tracing atau analisa project yang lebih luas.
