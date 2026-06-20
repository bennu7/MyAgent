# Dokumentasi Modul Agent (src/main/agent)

Modul ini berisi seluruh logika inti runtime, pengelolaan eksekusi, kebijakan tool (hygiene), alokasi kuota, koordinasi multi-agent, serta integrasi dengan LLM untuk MyAgent. Folder ini telah direorganisasi dari struktur flat menjadi struktur subfolder modular agar lebih mudah dipahami dan dipelihara.

---

## Struktur Folder dan Tanggung Jawab

Modul dibagi menjadi 7 subfolder berdasarkan perannya masing-masing:

### 1. runtime

Mengelola siklus hidup eksekusi agen dari awal hingga akhir.

- `context.ts`: Definisi tipe data `AgentExecutionContext` untuk melacak status jalannya agen.
- `preparer.ts`: Menyiapkan konteks eksekusi sebelum agen berjalan.
- `finalizer.ts`: Menangani pembersihan resource dan proses akhir setelah eksekusi selesai.
- `helpers.ts`: Kumpulan fungsi pembantu runtime seperti notifikasi desktop dan penanganan tipe stop.
- `session.ts`: Pengelolaan session obrolan agen.
- `model-routing.ts`: Pengaturan kuota pencarian/pembacaan dan pemilihan tingkat model berdasarkan instruksi.

### 2. execution

Mengorkestrasi langkah eksekusi agen dan interaksi dengan tools.

- `step-executor.ts`: Mengeksekusi satu langkah turn interaksi LLM dan tools.
- `tool-dispatch.ts`: Mengatur pemanggilan fungsi tool dan pengecekan higienitas (hygiene prechecks).
- `tools-resolver.ts`: Memilih tool mana saja yang aktif untuk sesi tertentu.
- `permission-manager.ts`: Menangani persetujuan dari user sebelum tool dieksekusi.

### 3. governor

Mengontrol kebijakan dan keamanan selama agen berjalan untuk mencegah loop tak terbatas.

- `tool-governor.ts`: Membatasi jumlah pemanggilan tool dalam satu turn.
- `tool-hygiene.ts`: Mencegah pemanggilan tool yang redundan atau berulang dengan parameter yang sama.
- `tool-capability.ts`: Menyediakan metadata kapabilitas sistem tool.
- `target-coverage.ts`: Melacak file dan baris kode yang sudah dibaca/dicari selama sesi.
- `focused-root.ts`: Membatasi direktori kerja aktif agen demi alasan keamanan.

### 4. budget

Mengelola kuota penggunaan token dan batasan resource eksternal.

- `message-budget.ts`: Memotong atau merangkum riwayat pesan obrolan jika melebihi batas token.
- `web-budget.ts`: Membatasi penggunaan pencarian web agar tidak berlebihan.

### 5. multi-agent

Mengatur koordinasi antara beberapa agen untuk menyelesaikan tugas kompleks.

- `coordinator.ts`: Memecah tugas menjadi subtask dan mengoordinasikan eksekusi antar agen pekerja.
- `worker-executor.ts`: Menjalankan eksekusi agen pembantu (worker).

### 6. llm

Menangani interaksi langsung dengan LLM provider dan pengelolaan respons.

- `generator.ts`: Mengirim payload ke provider dengan mekanisme fallback otomatis jika terjadi error.
- `response-handler.ts`: Melakukan parsing respons streaming LLM (konten, thinking/reasoning, dan pemanggilan tool).
- `message-helpers.ts`: Format sistem prompt dan struktur chat history.
- `summarizer.ts`: Merangkum riwayat pesan untuk optimasi context window.

### 7. model

Menentukan spesifikasi kemampuan model dan melacak kesehatannya.

- `capabilities.ts`: Memeriksa fitur model (seperti dukungan vision, system instructions, dll).
- `vision-fallback.ts`: Melakukan fallback ke model teks jika pengiriman gambar ke model vision gagal.
- `host-health-tracker.ts`: Melacak kesehatan host provider untuk meminimalisir kegagalan koneksi.

---

## Aturan Impor dan Pola Barrel Export

Modul ini menggunakan pola barrel export (`index.ts`) untuk mempermudah manajemen impor:

1. **Subfolder Barrel**: Setiap subfolder memiliki file `index.ts` yang mengekspor modul publik dari folder tersebut.
2. **Root Barrel**: File `src/main/agent/index.ts` mengekspor semua subfolder secara terpusat, sehingga modul eksternal cukup mengimpor dari root folder `./agent`.
3. **Penting untuk Menghindari Circular Dependency**: Modul di luar agen seperti model provider (`src/main/providers/*`) tidak boleh mengimpor langsung dari root barrel `../agent`. Hal ini karena model provider dimuat oleh `provider-gateway.ts`, yang juga dimuat oleh `coordinator.ts` di dalam folder agen. Gunakan impor langsung ke subfolder spesifik seperti `../agent/model` atau `../agent/llm`.

---

## Panduan Pengujian

Jika Anda melakukan perubahan pada kode di dalam folder ini, lakukan verifikasi dengan menjalankan perintah berikut secara berurutan:

1. Format kode:
   ```bash
   bun run format
   ```
2. Jalankan unit test:
   ```bash
   bun run test:run
   ```
3. Uji kompilasi build:
   ```bash
   bun run build
   ```
