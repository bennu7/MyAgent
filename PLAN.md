# Rencana Implementasi: Dynamic Chart Data Sandbox

# Rencana ini dibuat setelah selesai fitur Mermaid dan Chart Rendering.

Rencana ini menambahkan fitur **Interactive Data Sandbox** untuk visualisasi grafik (Chart). Fitur ini memungkinkan pengguna mengedit data angka dan label secara langsung di dalam tabel pada tab **Data**, yang secara instan memperbarui render grafik visual secara _real-time_, memperbarui ekspor berkas CSV, serta memperbarui unduhan gambar PNG chart.

## Keputusan Desain & Alur Data (State Hoisting)

Untuk mengimplementasikan sandbox data interaktif ini secara bersih dan mengikuti prinsip arsitektur React, alur data diatur sebagai berikut:

1. **State Hoisting ke Parent (`ChartPreview`)**:
   - `ChartPreview` akan mengelola state `localSpec` (bertipe `NormalizedChartSpec | null`).
   - State ini diinisialisasi ketika spesifikasi JSON grafik dari model berhasil divalidasi dan dinormalisasi.
   - Jika prop `source` berubah (misalnya ada pesan baru atau pembaruan prompt dari user), state `localSpec` akan diatur ulang (_reset_) ke spesifikasi awal yang baru.

2. **Kompilasi Dinamis**:
   - Konfigurasi rendering Chart.js (`chartConfig`) akan dihitung secara dinamis menggunakan React `useMemo` dengan dependensi state `localSpec`.
   - Perubahan data pada `localSpec` akan langsung memicu penghitungan ulang opsi dan data grafik untuk kemudian di-render ulang oleh canvas.

3. **Callback Pembaruan Tabel**:
   - `ChartPreview` akan meneruskan fungsi handler `onCellChange(rowIndex: number, colIndex: number, newValue: string)` ke `RichPreviewShell` sebagai properti opsional.
   - Di dalam `RichPreviewShell` (tab **Data**), baris-baris tabel tidak lagi bersifat statis melainkan dirender menggunakan elemen `<input>` dengan border tipis transparan yang akan memicu `onCellChange` saat mendeteksi event `onChange` atau `onBlur`.
   - **Validasi Tipe Data**:
     - Kolom pertama (`colIndex === 0`) menerima input teks biasa untuk mengedit **Label** kategori grafik.
     - Kolom berikutnya (`colIndex > 0`) menerima input tipe `number` untuk mengedit **Nilai Kuantitatif** pada dataset terkait. Input kosong atau tidak valid akan secara otomatis dinormalisasi menjadi `null` atau `0`.

4. **Sinkronisasi Ekspor & Unduhan**:
   - Tombol **Export CSV** di `RichPreviewShell` menggunakan properti `tableData` yang diperbarui secara dinamis oleh `localSpec`. Berkas CSV yang diunduh akan otomatis berisi modifikasi terbaru.
   - Tombol **Download PNG** mereferensikan elemen `<canvas>` dari DOM. Karena kanvas secara otomatis di-render ulang berdasarkan state grafik yang ter-update, berkas gambar PNG yang diunduh akan otomatis merefleksikan perubahan visual terbaru.

---

## Rencana Perubahan Kode

### Component Layer

#### [MODIFY] [RichPreviewShell.tsx](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/renderer/src/components/rich-preview/RichPreviewShell.tsx)

- Menambahkan opsional prop `onCellChange?: (rIdx: number, cIdx: number, val: string) => void` pada interface `RichPreviewShellProps`.
- Mengubah tabel render di tab **Data**:
  - Kolom label (`cIdx === 0`): Merender `<input type="text" className="w-full bg-transparent border-0 border-b border-transparent focus:border-border focus:ring-0 focus:outline-hidden py-0.5 px-1 font-sans text-foreground" />`
  - Kolom nilai (`cIdx > 0`): Merender `<input type="number" className="w-full bg-transparent border-0 border-b border-transparent focus:border-border focus:ring-0 focus:outline-hidden py-0.5 px-1 font-mono text-foreground" />`
  - Menghubungkan input dengan callback `onCellChange(rIdx, cIdx, e.target.value)`.
- Menambahkan indikator visual halus berupa teks ketikan _"Modifikasi Aktif"_ di sebelah kanan judul grafik jika data terdeteksi telah disunting oleh pengguna.

#### [MODIFY] [ChartPreview.tsx](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/renderer/src/components/rich-preview/ChartPreview.tsx)

- Mengubah state `normalized` menjadi state dinamis `localSpec`.
- Menambahkan fungsi callback `handleCellChange(rIdx: number, cIdx: number, val: string)`:
  - Membuat salinan mendalam (_deep copy_) dari `localSpec`.
  - Jika `cIdx === 0`, ubah label pada indeks `rIdx` di `labels` dan sinkronisasikan dengan baris pertama data tabel.
  - Jika `cIdx > 0`, ubah nilai numerik pada dataset indeks `cIdx - 1` di baris `rIdx`. Konversi nilai masukan ke `number` atau `null`.
  - Regenerasi `tableData` di dalam salinan spesifikasi tersebut.
  - Perbarui state `localSpec`.
- Meneruskan `localSpec.tableData` dan callback `handleCellChange` ke `<RichPreviewShell>`.

---

## Rencana Verifikasi

### Pengujian Otomatis

- Jalankan pemeriksaan tipe: `npm run typecheck`
- Jalankan unit test: `npm run test:run`
- Jalankan build produksi: `npm run build`

### Verifikasi Manual

1. Minta asisten AI membuat grafik data, contoh: grafik garis penjualan bulanan.
2. Buka tab **Data** pada visualizer grafik tersebut.
3. Coba ubah salah satu nilai angka penjualan bulan tertentu (misal dari `150` menjadi `500`).
4. Pastikan grafik visual pada tab **Preview** langsung ber-update menampilkan grafik yang melesat tinggi di bulan tersebut secara instan.
5. Unduh grafik tersebut sebagai gambar PNG, dan pastikan gambar yang diunduh menampilkan grafik hasil modifikasi (`500`).
6. Ekspor data ke CSV, dan pastikan file CSV berisi angka terbaru (`500`).
