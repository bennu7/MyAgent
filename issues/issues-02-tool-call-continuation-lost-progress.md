# Issue 02: Kehilangan Jejak Tool Calls Saat Dibatalkan (Cancellation Lost Progress)

## Metadata Analisa

- Analis: Antigravity
- Tanggal analisa: 2026-06-26
- Jam analisa: 21:23 WIB
- Scope: Checkpoint continuation system, intent detector, cancellation handler, dan history rehydration.
- Status: [ ] In Progress

## Ringkasan

Ketika eksekusi asisten dibatalkan (*cancelled*) oleh pengguna di tengah jalan, jejak pemanggilan tool yang sudah berhasil dijalankan sering kali hilang saat pengguna mencoba melanjutkan percakapan (*resume*). Asisten cenderung mengulang pemanggilan tool dari awal, alih-alih melanjutkan dari status terakhir yang tersimpan.

## Evidence Saat Ini

Pada pengujian nyata:
1. User menginstruksikan: `"project ini cukup gede ya? analisa hingga @[package.json] dan konfirmasi package terbaru itu apa?"`
2. Asisten berjalan dan mengeksekusi beberapa tool calls.
3. User membatalkan eksekusi di tengah jalan.
4. User mengirim pesan lanjutan: `"lanjtukan analisa package lainnya"` (terdapat typo `"lanjtukan"` dari seharusnya `"lanjutkan"`).
5. Asisten kehilangan jejak kemajuan langkah sebelumnya dan mengulang dari awal atau gagal memulihkan checkpoint aktif.

Hasil pemeriksaan database SQLite pada tabel `tool_execution_checkpoints` menunjukkan data baris bernilai `0` (kosong), atau ketika checkpoint berhasil tersimpan, asisten tetap gagal memulihkannya saat resume.

## Problem

Terdapat tiga masalah utama yang menyebabkan kegagalan ini:

1. **Gagal Deteksi Intent karena Typo (Penyebab Utama)**:
   - Pengguna mengirim perintah kelanjutan dengan typo: `"lanjtukan analisa package lainnya"`.
   - Pola regex pada `CONTINUE_PATTERNS` di `intent-detector.ts` menggunakan pencocokan ketat `/^(lanjut|lanjutin|lanjutkan)\b/i`.
   - Kata `"lanjtukan"` tidak cocok dengan regex tersebut, sehingga sistem mengabaikan checkpoint aktif dan memulai eksekusi dari awal (sebagai run baru).

2. **Pengabaian Checkpoint pada Fase Thinking (Telah Diperbaiki)**:
   - Jika pembatalan terjadi ketika asisten sedang memikirkan (*thinking*) langkah berikutnya, seluruh tool call di step sebelumnya sudah selesai (`pendingTools.length === 0`).
   - Logika lama di `saveCheckpointFromContext` membatalkan penyimpanan checkpoint jika tidak ada tool yang pending, sehingga seluruh history progress yang belum sempat ditulis secara permanen ke SQLite (`conversations` / `tool_calls`) hilang sepenuhnya.

3. **Pemberitahuan Resume Terhapus dari UI**:
   - Di sisi renderer (`useAgentExecution.ts` / `useAgentAbort.ts`), ketika cancel ditekan, pesan asisten placeholder dihapus dari layar dan tidak pernah disimpan ke SQLite. Akibatnya, riwayat chat di UI tidak menampilkan indikasi visual bahwa asisten sempat berjalan sebelum di-cancel.

## Root Cause Analysis

1. **Regex Intent Detector Kurang Fleksibel**:
   Pencocokan intent kelanjutan berbasis kata kunci sangat sensitif terhadap salah ketik (typo) kecil seperti `lanjtukan`, `lanjt`, `teruskna`, dsb. Karena pesan kelanjutan memiliki panjang > 10 karakter, ia melewati pencocokan implisit (`trimmed.length < 10`) dan langsung gagal dideteksi.

2. **Desain Persistence Atomik**:
   Pesan asisten dan tool calls hanya ditulis secara permanen ke SQLite saat finalizer eksekusi berhasil berjalan secara normal. Jika eksekusi dibatalkan, checkpoint adalah satu-satunya mekanisme penyelamat progress. Jika checkpoint gagal disimpan (karena kondisi `pendingTools === 0` atau deteksi intent gagal), seluruh progress tersebut hangus.

## Solusi yang Diusulkan

### 1. Toleransi Typo pada Intent Detector (`intent-detector.ts`)
Perluas `CONTINUE_PATTERNS` untuk mencakup variasi salah ketik yang umum dalam Bahasa Indonesia:
```typescript
const CONTINUE_PATTERNS = [
  // Indonesian (with typo tolerance)
  /^(lanjut|lanjutin|lanjutkan|lanjt|lanjtukan|lanjutan|lnjut|lnjutkan)\b/i,
  /^(terus|terusin|teruskan|trus|trusin|truskan)\b/i,
  /^(sambung|sambungin|smbung)\b/i,
  // ...
]
```
Atau gunakan pencocokan jarak Levenshtein / kesamaan kata jika kata pertama sangat mirip dengan kata kunci kelanjutan.

### 2. Peningkatan Logika Deteksi Implicit Continue
Jika ada checkpoint berstatus `'active'` di database, dan pesan user berikutnya sangat mirip atau mengandung substring kelanjutan (meskipun posisinya tidak di awal kata), sistem harus lebih condong untuk melakukan resume daripada mengabaikannya.

### 3. Log Diagnosa Lanjutan
Menambahkan penanganan log error yang jelas pada console main process saat checkpoint gagal dimuat atau gagal di-inject, agar developer dapat melacak kegagalan pemulihan secara andal.

## Expected Behavior

1. User mengirim perintah kelanjutan (meskipun ada typo seperti `"lanjtukan"`).
2. Sistem mendeteksi kecocokan kelanjutan, memuat checkpoint aktif terakhir, dan menyuntikkan history pesan yang terselamatkan.
3. Asisten melanjutkan dari langkah terakhir tanpa mengulang tool calls yang sudah sukses.

## Acceptance Criteria

- Perintah dengan typo umum Bahasa Indonesia (seperti `lanjtukan`) berhasil memicu kelanjutan checkpoint.
- Tabel `tool_execution_checkpoints` terisi dengan status progress yang benar saat dibatalkan.
- Progress tool calls yang sudah sukses terselamatkan dan tidak dijalankan ulang saat resume.

## Test Plan

1. Tambahkan unit test baru di `intent-detector.test.ts` untuk memverifikasi variasi typo kelanjutan Bahasa Indonesia.
2. Jalankan simulasi pembatalan dan verifikasi pemulihan checkpoint menggunakan input typo.
