# Rencana Implementasi: Optimasi Adaptive Search/Read Quota (ISSUE-044)

Rencana ini diajukan untuk meningkatkan efisiensi dan fleksibilitas agen dalam membaca/mencari berkas menggunakan tool `searchCode` dan `readFile` secara dinamis/adaptif berdasarkan tipe tugas, menggantikan batas statis `MAX_SEARCH_QUOTA = 6` yang terlalu konservatif untuk analisis mendalam.

---

## Deskripsi Goal

Saat ini, `MAX_SEARCH_QUOTA` dibatasi keras sebanyak 6 kali per single turn. Hal ini mencegah _infinite loop_ tetapi memotong paksa proses analisis codebase yang kompleks di sesi baru.
Dengan adanya _duplicate tool call detector_ (yang sudah berjalan dengan mendeteksi parameter persis sama), kita dapat menaikkan kuota pembacaan berkas secara aman dan adaptif berdasarkan tipe tugas yang diidentifikasi dari perintah user (intent classification).

---

## User Review Required

> [!IMPORTANT]
> **Heuristik Klasifikasi Intent Tugas**
> Klasifikasi tugas dilakukan menggunakan pencocokan kata kunci (keyword-based regex) sederhana secara lokal pada prompt pengguna. Ini sangat cepat, bebas biaya token tambahan, dan andal untuk mengkategorikan kompleksitas tugas ke dalam 6 tier:
>
> - `simple_question` (kuota: 4)
> - `targeted_edit` (kuota: 8)
> - `debugging` (kuota: 10)
> - `codebase_analysis` (kuota: 15)
> - `large_refactor` (kuota: 20)
> - `explicit_audit` (kuota: 25)

> [!WARNING]
> **Global Hard Cap & Max Steps Guard**
> Batas maksimum mutlak tetap diatur pada `MAX_SEARCH_READ_HARD_CAP = 25` untuk mencegah kebocoran token yang ekstrem. Selain itu, kuota yang di-resolve tidak akan pernah melebihi `maxSteps` (jumlah langkah maksimum agen) yang dikonfigurasi pada putaran tersebut.

---

## Open Questions

Tidak ada pertanyaan terbuka saat ini. Heuristik klasifikasi lokal dipilih agar tidak membebani latency dan biaya token sebelum ReAct loop dimulai.

---

## Reviewer Notes & Required Revisions Before Execution

Plan ini layak dieksekusi, tetapi sebaiknya tidak diimplementasikan persis seperti draft awal. Revisi berikut perlu diterapkan agar implementasi lebih aman, testable, dan tidak menambah ukuran `agent-runtime.ts` secara berlebihan.

### 1. Pisahkan quota logic dari `agent-runtime.ts`

Jangan menaruh `SEARCH_READ_QUOTA_BY_TASK`, `classifyTaskIntent()`, dan `resolveSearchReadQuota()` langsung di `agent-runtime.ts`. Buat modul baru:

```txt
src/main/agent/search-read-quota.ts
```

Modul ini menjadi unit kecil yang bisa dites tanpa mock provider, IPC, atau tool registry.

Target export:

```ts
export type TaskType =
  | 'simple_question'
  | 'targeted_edit'
  | 'debugging'
  | 'codebase_analysis'
  | 'large_refactor'
  | 'explicit_audit'

export function classifyTaskIntent(prompt: string): TaskType

export function resolveSearchReadQuota(input: {
  prompt: string
  maxSteps: number
  model?: string
  contextLimit?: number
}): {
  taskType: TaskType
  quota: number
  hardCap: number
  reason: string
}
```

### 2. Perbaiki urutan klasifikasi intent

Draft awal mengurutkan `codebase_analysis` sebelum `debugging`. Ini berisiko salah klasifikasi untuk prompt seperti “analisis error ini” atau “review kenapa build fail”.

Urutan yang disarankan:

1. `explicit_audit`
2. `large_refactor`
3. `debugging`
4. `targeted_edit`
5. `codebase_analysis`
6. `simple_question`

Sinyal debugging/error lebih spesifik daripada sinyal analysis/review umum.

### 3. Jangan anggap `jelaskan` standalone sebagai `codebase_analysis`

Kata `jelaskan` terlalu luas. Prompt seperti “jelaskan apa itu React” tidak membutuhkan 15 operasi search/read.

`jelaskan` hanya boleh menaikkan tier ke `codebase_analysis` jika muncul bersama sinyal codebase/project/architecture, misalnya:

- `jelaskan arsitektur`
- `jelaskan struktur project`
- `jelaskan codebase`
- `jelaskan alur kerja`
- `analisis project`
- `review arsitektur`

### 4. Hati-hati dengan keyword `security`

Jangan klasifikasikan `security` tunggal sebagai `explicit_audit`. Prompt seperti “update security settings label” lebih cocok sebagai `targeted_edit`.

`explicit_audit` sebaiknya dipilih untuk kombinasi atau istilah kuat seperti:

- `audit security`
- `security audit`
- `review security`
- `vulnerability`
- `kerentanan`
- `celah keamanan`
- `scan security`

### 5. Jangan inject `_quotaWarning` ke result yang disimpan/ditampilkan

Jika `_quotaWarning` ditambahkan ke hasil tool asli, warning bisa ikut tersimpan di DB atau tampil di UI tool history. Batasi warning hanya untuk konteks LLM.

Target behavior:

- UI menerima `result` asli.
- DB menyimpan `result` asli atau hasil trim normal.
- Message context untuk model menerima result yang sudah diberi `_quotaWarning` jika kuota hampir habis.

Contoh arah implementasi:

```ts
const resultForContext = addQuotaWarningIfNeeded(
  provider.id === 'agentrouter'
    ? trimToolResultForAgentRouter(result)
    : tokenManager.trimToolResult(result),
  quotaState
)
```

### 6. Pertimbangkan stable stringify untuk duplicate detector

`JSON.stringify(tc.toolArgs)` bisa gagal mendeteksi duplikat semantik jika urutan key object berbeda.

Contoh:

```ts
{ "query": "abc", "path": "." }
{ "path": ".", "query": "abc" }
```

Keduanya semantik sama, tetapi string berbeda. Jika masuk scope, tambahkan helper `stableStringify()` untuk normalisasi key object sebelum duplicate comparison. Jika tidak masuk scope implementasi awal, catat sebagai follow-up test/improvement.

### 7. Observability perlu return metadata quota

`resolveSearchReadQuota()` sebaiknya mengembalikan object, bukan hanya number, agar runtime bisa log:

- `taskType`
- `quota`
- `hardCap`
- `reason`
- `maxSteps`

Ini penting untuk tuning setelah diuji pada project nyata.

### 8. Test false-positive wajib ditambahkan

Tambahkan test untuk memastikan classifier tidak over-upgrade:

- “jelaskan apa itu React” → `simple_question`
- “perbaiki error build ini” → `debugging`, bukan `targeted_edit`
- “update security settings label” → `targeted_edit`, bukan `explicit_audit`

---

## Proposed Changes

### Main Process Components

---

#### [NEW] [search-read-quota.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/agent/search-read-quota.ts)

- Tambahkan tipe `TaskType`.
- Tambahkan konstanta `SEARCH_READ_QUOTA_BY_TASK` dan `MAX_SEARCH_READ_HARD_CAP`.
- Implementasikan fungsi `classifyTaskIntent(prompt: string): TaskType` berdasarkan heuristik keyword lokal dengan urutan prioritas:
  1. `explicit_audit`
  2. `large_refactor`
  3. `debugging`
  4. `targeted_edit`
  5. `codebase_analysis`
  6. `simple_question`
- Hindari false-positive:
  - `jelaskan` standalone tidak otomatis menjadi `codebase_analysis`.
  - `security` standalone tidak otomatis menjadi `explicit_audit`.
- Implementasikan `resolveSearchReadQuota(input)` yang mengembalikan metadata:

  ```ts
  {
    taskType: TaskType
    quota: number
    hardCap: number
    reason: string
  }
  ```

- Pastikan `quota <= maxSteps` dan `quota <= MAX_SEARCH_READ_HARD_CAP`.
- Jika masuk scope, tambahkan `stableStringify()` untuk membantu duplicate detector mendeteksi argumen semantik sama dengan urutan key berbeda.

---

#### [MODIFY] [agent-runtime.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/agent/agent-runtime.ts)

- Import `resolveSearchReadQuota()` dari `search-read-quota.ts`.
- Resolve quota sekali di awal eksekusi agent turn berdasarkan prompt dan `maxSteps`.
- Ganti `const MAX_SEARCH_QUOTA = 6` dengan quota adaptif hasil resolver.
- Pertahankan duplicate detector sebagai guard utama anti-loop.
- Jika `stableStringify()` ditambahkan, gunakan untuk mengganti `JSON.stringify(tc.toolArgs)` pada duplicate detector.
- Saat kuota tersisa 2 atau 1 pemanggilan, tambahkan `_quotaWarning` hanya pada `resultForContext` yang dikirim ke LLM context, bukan pada `result` asli yang dikirim ke UI atau disimpan ke DB.
- Catat observabilitas kuota terpilih ke log Electron dengan metadata `taskType`, `quota`, `hardCap`, `reason`, dan `maxSteps`.

---

#### [MODIFY] [system-prompt-service.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/services/system-prompt-service.ts)

- Tambahkan instruksi sistem tambahan dalam Bahasa Inggris dan Bahasa Indonesia agar model menyadari keberadaan `_quotaWarning` dan segera mengemas analisis ketika melihat peringatan tersebut.

---

#### [NEW] [search-read-quota.test.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/agent/__tests__/search-read-quota.test.ts)

- Buat berkas unit test baru menggunakan Vitest untuk menguji:
  - Klasifikasi intent tugas (`classifyTaskIntent`).
  - Resolusi kuota adaptif (`resolveSearchReadQuota`).
  - Guard `quota <= maxSteps`.
  - Guard `quota <= MAX_SEARCH_READ_HARD_CAP`.
  - False-positive cases:
    - “jelaskan apa itu React” → `simple_question`.
    - “perbaiki error build ini” → `debugging`.
    - “update security settings label” → `targeted_edit`.

#### [OPTIONAL] [agent-runtime.test.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/agent/__tests__/agent-runtime.test.ts)

- Tambahkan test integration-level hanya jika runtime sudah mudah dimock:
  - Duplicate detector tetap memblokir tool call identik.
  - `_quotaWarning` hanya masuk ke LLM context, bukan result UI/persisted.

---

## Verification Plan

### Automated Tests

- Jalankan pemeriksaan tipe statis:
  ```bash
  bun run typecheck
  ```
- Jalankan test suite baru menggunakan Vitest:
  ```bash
  bun run test:run
  ```
- Jalankan production build untuk memastikan keutuhan bundle:
  ```bash
  bun run build
  ```

### Manual Verification

- Jalankan aplikasi:
  ```bash
  bun run dev
  ```
- Uji prompt sederhana (misal: "Halo apa kabar") -> Verifikasi di console log bahwa tier `simple_question` terpilih (kuota 4).
- Uji prompt false-positive: "jelaskan apa itu React" -> Verifikasi tetap `simple_question`, bukan `codebase_analysis`.
- Uji prompt analisis (misal: "Jelaskan arsitektur project ini secara mendalam") -> Verifikasi di log bahwa tier `codebase_analysis` terpilih (kuota 15).
- Uji prompt debugging: "perbaiki error build ini" -> Verifikasi `debugging` terpilih, bukan `targeted_edit`.
- Uji prompt security targeted edit: "update security settings label" -> Verifikasi `targeted_edit` terpilih, bukan `explicit_audit`.
- Verifikasi bahwa duplicate detector tetap memblokir jika ada parameter yang sama berulang kali.
- Verifikasi `_quotaWarning` tidak tampil sebagai result asli di UI tool history dan tidak ikut tersimpan sebagai output tool permanen.
