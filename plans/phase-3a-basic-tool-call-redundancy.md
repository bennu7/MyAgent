# PLAN-3A: Basic Tool Call Redundancy Control

Dokumen ini mencatat fase pertama perbaikan tool calls setelah commit `040c4e8`. Fokus fase ini adalah menghentikan pemborosan yang paling jelas tanpa membangun orchestration besar.

Status audit source saat plan dibuat: implementasi saat ini baru mencakup sebagian PLAN-3A. Sudah ada exact duplicate lintas step, per-step/total tool limit, write budget, web dedup, dan search/read quota dasar. Gap penting yang harus ditutup di fase ini: `readFileLines` belum masuk quota, belum ada overlap detection, normalisasi search belum mencakup semua argumen penting, dan duplicate result masih berupa warning/error generik.

---

## Tujuan

Mengurangi tool call redundant yang langsung berdampak ke biaya token dan waktu eksekusi.

Fase ini belum memaksa workflow seperti `discover -> inspect -> patch -> done`. Fokusnya hanya hygiene dasar:

- tool call yang sama tidak dieksekusi ulang,
- search yang sama tidak diulang,
- read range yang overlap tidak dibaca ulang,
- verify setelah patch sukses tidak dilakukan kecuali perlu,
- model diberi feedback eksplisit ketika tool call diblokir.

---

## Masalah Yang Ingin Diselesaikan

### 1. Exact Duplicate Tool Calls

Contoh masalah:

```text
grepFile(path="src/app.ts", pattern="PROCESSING_TIMEOUT")
grepFile(path="src/app.ts", pattern="PROCESSING_TIMEOUT")
```

Dua call ini menghasilkan output yang sama dan membuang token.

Perbaikan:

- Normalisasi `toolName + args`.
- Simpan fingerprint tool call yang sudah dieksekusi.
- Jika fingerprint muncul lagi, jangan eksekusi tool asli.
- Return compact warning atau cached summary.

Contoh response ke model:

```json
{
  "skipped": true,
  "reason": "duplicate_tool_call",
  "message": "This exact grepFile call was already executed in step 2. Use the existing result instead of searching again."
}
```

---

### 2. Similar Duplicate Tool Calls

Contoh masalah:

```text
searchCode(directory="src", pattern="PROCESSING_TIMEOUT")
grepFile(path="src/main/config.ts", pattern="PROCESSING_TIMEOUT")
```

Call kedua bisa valid kalau file target memang sudah diketahui, tetapi sering terjadi call broad search dan narrow search diulang tanpa alasan.

Perbaikan awal:

- Buat canonical query untuk search:
  - lower-case pattern,
  - trim whitespace,
  - collapse multiple spaces,
  - normalize directory/path.
- Tandai search broad yang sudah menemukan target.
- Jika call baru mencari pattern yang sama pada scope yang sama atau lebih luas, skip.
- Jika call baru lebih sempit dan memberi konteks baru, allow.

Policy awal:

| Kondisi                                                   | Aksi  |
| --------------------------------------------------------- | ----- |
| Same tool + same args                                     | Skip  |
| Same pattern + same directory                             | Skip  |
| Same pattern + broader directory setelah target ditemukan | Skip  |
| Same pattern + specific file yang belum pernah diperiksa  | Allow |
| Different pattern walau file sama                         | Allow |

---

### 3. Repeated Search Setelah Target Ditemukan

Contoh masalah:

```text
grepFile menemukan target di src/foo.ts:42
model memanggil searchCode lagi untuk pattern yang sama
```

Perbaikan:

- Setelah target file + line ditemukan, simpan sebagai `locatedTarget`.
- Search berikutnya untuk target yang sama harus diblokir kecuali ada alasan baru.
- Feedback harus mengarahkan langkah berikutnya.

Contoh feedback:

```text
Target already located at src/foo.ts:42. Do not search again. Read the relevant line range or proceed with patchFile if context is sufficient.
```

---

### 4. Overlapping readFileLines

Contoh masalah:

```text
readFileLines(path="src/foo.ts", startLine=40, endLine=90)
readFileLines(path="src/foo.ts", startLine=55, endLine=80)
```

Call kedua sepenuhnya overlap dan harus skip.

Policy awal:

| Kondisi                                     | Aksi                                           |
| ------------------------------------------- | ---------------------------------------------- |
| Range baru fully contained dalam range lama | Skip, return cached summary                    |
| Range baru overlap sebagian                 | Allow hanya jika bagian non-overlap signifikan |
| Range baru bersebelahan dan kecil           | Allow, tapi sarankan range minimal             |
| Full file read setelah targeted read cukup  | Deny kecuali file kecil atau user eksplisit    |

Data yang disimpan:

```ts
interface ReadRangeRecord {
  path: string
  startLine: number
  endLine: number
  step: number
  resultRef: string
}
```

---

### 5. No Unnecessary Verify Setelah Patch Sukses

Contoh masalah:

```text
patchFile sukses
model memanggil grepFile/readFileLines untuk memastikan patch
```

Verify ini boros token jika tool write sudah mengembalikan status sukses.

Policy awal:

- Setelah `patchFile`, `editFile`, atau `createFile` sukses, jangan auto-verify.
- Verify hanya allow jika:
  - user minta eksplisit,
  - tool write mengembalikan warning/ambigu,
  - patch gagal,
  - ada risiko konflik karena file berubah di luar agent,
  - perubahan sangat kritikal dan membutuhkan validasi eksplisit.

Feedback saat verify diblokir:

```text
Patch succeeded. Verification read is skipped by default to save tokens. Summarize the change unless the user explicitly requested verification.
```

---

## Lokasi Implementasi Yang Disarankan

Kemungkinan titik integrasi:

- `src/main/agent/agent-tool-dispatch.ts`
  - Tempat paling dekat untuk deny/skip sebelum tool dieksekusi.
- `src/main/agent/search-read-quota.ts`
  - Bisa menampung helper normalisasi query search/read.
- File baru opsional:
  - `src/main/agent/tool-call-hygiene.ts`
  - Berisi logic dedup, overlap detection, dan policy skip.

---

## Struktur Data Minimal

```ts
interface ToolCallFingerprint {
  toolName: string
  canonicalArgs: string
}

interface SearchRecord {
  toolName: 'searchCode' | 'grepFile'
  directory?: string
  path?: string
  pattern: string
  normalizedPattern: string
  matchedFiles: string[]
  matchedLines?: Array<{ path: string; line: number }>
  step: number
  resultRef: string
}

interface WriteRecord {
  toolName: 'patchFile' | 'editFile' | 'createFile'
  path: string
  success: boolean
  oldHash?: string
  newHash?: string
  step: number
}
```

---

## Acceptance Criteria

- Exact duplicate call lintas step tidak mengeksekusi tool asli.
- `grepFile`/`searchCode` dengan pattern dan scope yang sama tidak mengulang output besar.
- `readFileLines` yang fully overlap tidak mengeksekusi tool asli.
- Verify read setelah successful patch diblokir secara default.
- Warning yang dikirim ke model berisi next action yang jelas, bukan warning generik.
- Tidak mengubah behavior tool untuk kasus user eksplisit meminta verifikasi atau pencarian ulang.

---

## Non-Goals

Fase ini tidak mengimplementasikan:

- state machine penuh,
- edit transaction,
- planner,
- forced workflow phase,
- semantic KV cache besar,
- message compaction agresif.

Semua itu ditunda ke fase berikutnya setelah redundancy dasar stabil.
