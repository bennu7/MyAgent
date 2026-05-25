**Status Done: ✅**
Searched for "conversation.list"
Searched for "list("
Searched for "conversations"
Viewed conversation-service.ts:15-60
Searched for "loadHistory"
Searched web: "context window switching llm client side history sliding window"

Cara kerja _context window_ pada LLM saat terjadi pergantian model (_model switching_) di dalam satu sesi percakapan yang sama memiliki beberapa aspek mekanis yang menarik.

Berikut adalah penjelasan mendalam tentang apa yang terjadi di balik layar, baik secara teori maupun implementasi riil pada industri LLM (seperti OpenAI, Gemini, dan Anthropic).

---

### Konsep Dasar: LLM API bersifat _Stateless_

Sebelum membahas skenario Anda, penting untuk dipahami bahwa **hampir semua API LLM (OpenAI, Gemini, OpenRouter) bersifat _stateless_ (tidak menyimpan status)**.

Artinya, server LLM tidak mengingat apa yang Anda katakan 5 menit yang lalu. Setiap kali Anda mengirim pesan baru, aplikasi client (seperti MyAgent) harus mengirimkan **seluruh riwayat percakapan** kembali ke API.

---

### Skenario 1: Beralih dari Model A (128k) ke Model B (1000k)

> _Kondisi awal: Penggunaan di Model A mencapai 10% (12.8k tokens)._

Ketika Anda mengganti model ke Model B di sesi yang sama:

1. **Tokenisasi Ulang (_Re-tokenization_)**:
   Setiap keluarga model memiliki **Tokenizer**-nya sendiri (misalnya, OpenAI menggunakan _tiktoken_ `cl100k_base` atau `o200k_base`, Llama menggunakan _LlamaTokenizer_, dan Gemini menggunakan _SentencePiece_). Teks riwayat Anda yang tadinya setara 12.8k token di Model A akan di-tokenisasi ulang oleh tokenizer Model B. Jumlah token akhirnya mungkin akan sedikit bergeser (misal menjadi 12k atau 13.5k token) tergantung seberapa efisien tokenizer baru membaca teks tersebut.
2. **Kapasitas Konteks Baru**:
   Karena limit Model B sangat besar (1.000k tokens / 1 juta tokens), riwayat percakapan ~12.8k token tersebut sekarang hanya akan memakan sekitar **1.28%** dari total kapasitas context window Model B.
3. **Dampak pada Performa**:
   Transisi ini akan berjalan **sangat mulus**. Model B memiliki sisa ruang kosong yang melimpah (~987k token) untuk membaca pesan baru Anda, menggunakan _tools_ (agentic loop), dan menghasilkan respon yang sangat panjang.

---

### Skenario 2: Beralih dari Model B (1000k) ke Model A (128k)

> _Kondisi awal: Percakapan berlanjut di Model B hingga memakan 10% kapasitasnya (100k tokens)._

Ketika Anda beralih kembali ke Model A (limit 128k) di sesi yang sama, situasinya menjadi lebih kritis:

1. **Kepadatan Konteks Tinggi**:
   Riwayat percakapan sebesar 100k token akan dikirimkan ke Model A. Setelah di-tokenisasi ulang untuk Model A, data tersebut akan memakan sekitar **78%** dari total kapasitas 128k token milik Model A.
2. **Dampak pada Performa & Biaya**:
   - **Kecepatan**: Waktu respons pertama model (_Time to First Token_ / TTFT) akan terasa lebih lambat. Model A harus memproses kalkulasi _attention mechanism_ untuk 100k token secara sekaligus sebelum mulai mengetik jawaban.
   - **Sisa Ruang**: Model A hanya memiliki sisa ruang sebesar ~28k token. Jumlah ini harus dibagi untuk prompt baru Anda dan jawaban yang akan dihasilkan oleh Model A.
   - **Biaya**: Setiap kali Anda mengirim chat baru, Anda harus membayar biaya input token sebesar 100k token karena riwayat tersebut selalu dikirim berulang-ulang.

3. **Apa yang terjadi jika melebihi limit? (Misal riwayat bertumbuh hingga 150k token di Model B, lalu pindah ke Model A)**:
   - **Kasus Tanpa Pengelolaan (API Error)**: Jika sistem mengirimkan seluruh 150k token secara mentah ke Model A, API Model A akan langsung menolak request tersebut dan mengembalikan error `400 Bad Request: Context window exceeded`.
   - **Kasus Dengan Pengelolaan di MyAgent**: Di dalam codebase MyAgent saat ini, pemuatan riwayat dibatasi pada **20 pesan terakhir** via fungsi `loadHistory(projectId, agentId, 20)`.
     - Jika 20 pesan terakhir tersebut berukuran total < 128k token, perpindahan model akan sukses, tetapi pesan-pesan sebelum 20 pesan terakhir tersebut akan "hilang" dari ingatan Model A (terpotong).
     - Jika 20 pesan terakhir tersebut tetap melebihi 128k token (misal karena ada lampiran file besar atau output eksekusi tool panjang), aplikasi akan error kecuali jika diimplementasikan mekanisme pemangkasan yang lebih agresif.

---

### Referensi Cara Kerja Real di Industri

Aplikasi kelas industri (seperti ChatGPT Web, Claude.ai, atau LangChain) menggunakan beberapa teknik khusus untuk menangani transisi konteks ini secara dinamis:

#### 1. Sliding Window (Jendela Geser) berbasis Tokenizer

Sistem tidak memotong berdasarkan jumlah pesan (seperti aturan _max 20 pesan_ di MyAgent), melainkan menghitung total token secara dinamis menggunakan library tokenizer lokal (seperti `tiktoken` di sisi Node.js).

- **Mekanisme**: Jika total token riwayat melebihi limit model target (dikurangi cadangan output sebesar 4k-8k token), sistem akan memotong pesan paling tua satu per satu dari antrean hingga total token muat di dalam limit model.
- **Prioritas Instruksi**: _System Prompt_ (instruksi awal agen) **tidak pernah boleh dipotong**. Sistem akan mempertahankan _System Prompt_ di baris teratas, memotong percakapan di bagian tengah (pesan lama), dan menyertakan pesan-pesan terbaru.

#### 2. Model Routing & Context Compression

Pada sistem agen multi-model, terdapat mekanisme kompresi:

- **Summarization**: Ketika riwayat chat terlalu panjang, sistem secara otomatis meminta model yang murah (seperti GPT-4o-mini) untuk merangkum percakapan lama menjadi satu paragraf ringkas, lalu menggantikan pesan-pesan lama tersebut dengan rangkuman tersebut untuk menghemat ruang jendela konteks.
- **Retrieval-Augmented Generation (RAG) untuk Memori**: Alih-alih mengirim seluruh riwayat, pesan-pesan lama diubah menjadi _vector embedding_ dan disimpan ke database. Hanya riwayat yang paling relevan dengan pertanyaan user saat ini yang ditarik dan disisipkan ke dalam konteks.

# Rencana Implementasi Manajemen Jendela Konteks & Token Dinamis (Model Switching)

Rencana ini menjelaskan cara mengatasi batasan jendela konteks (_context window_) dan manajemen token saat pengguna beralih model LLM melalui OpenRouter di tengah sesi percakapan yang sama.

> [!NOTE]
> **Temuan Kunci dari Dokumentasi OpenRouter**:
> Berdasarkan dokumentasi resmi OpenRouter [Usage Accounting](https://openrouter.ai/docs/cookbook/administration/usage-accounting), OpenRouter secara otomatis menyertakan data penggunaan token (`usage`) yang dihitung menggunakan tokenizer asli model aktif di setiap respons API (termasuk chunk terakhir pada streaming). Parameter lama seperti `stream_options: { include_usage: true }` sudah didepresiasi karena data token sekarang selalu dikirim secara gratis dan otomatis.

---

## Pembagian Kebutuhan Token

Framing masalah token counting dibagi menjadi dua kebutuhan yang berbeda secara mendasar:

### 1. PRE-SEND (Sebelum Kirim / Sisi Klien & Deteksi Overflow)

- **Tujuan**:
  1. Memberikan preview estimasi jumlah token di input bar saat user mengetik.
  2. Mendeteksi potensi _context overflow_ secara offline sebelum prompt dikirim, guna memutuskan apakah perlu memicu perangkuman (_auto-summarization_ / _context compression_).
- **Metode**: **Smart Heuristic (Heuristik Cerdas)**.
  - Karena sifatnya estimasi, kita tidak memerlukan library tokenizer lokal (seperti `js-tiktoken`) yang menambah overhead bundle 1-2 MB.
  - Estimasi offline cerdas akan membedakan jenis teks untuk akurasi optimal dengan **Safety Buffer 15-20%** untuk menghindari kegagalan request (API 400).

### 2. POST-SEND (Setelah Response / Penyimpanan Riwayat & Database)

- **Tujuan**: Menyimpan jumlah token riil yang digunakan untuk prompt (`input_tokens`) dan respons (`output_tokens`) ke database untuk melacak penggunaan secara presisi.
- **Metode**: **Native OpenRouter Usage Accounting**.
  - Kita mengambil angka penggunaan token akurat langsung dari objek `usage` yang dikembalikan oleh OpenRouter di akhir setiap respons (baik streaming chunk terakhir maupun respons non-streaming).
  - **Zero dependency**: Tidak memerlukan pustaka tokenizer lokal apa pun di sisi backend.

---

## Rumus Smart Heuristic (PRE-SEND Estimation)

Untuk pre-send token counting, kita mengimplementasikan modul estimator cerdas offline berbasis deteksi teks:

1. **ASCII / Natural English**: `1 karakter ≈ 0.25 token` (karakter dibagi 4.0).
2. **Bahasa Indonesia / Non-English Latin**: `1 karakter ≈ 0.33 token` (karakter dibagi 3.0). Deteksi berdasarkan karakter non-ASCII rendah atau kata populer Bahasa Indonesia (misal: "yang", "dan", "dengan", "untuk").
3. **CJK / Emojis (Non-Latin)**: `1 karakter ≈ 1.33 token` (karakter dikali 1.33). Deteksi berdasarkan rentang unicode CJK.
4. **Code Block / JSON (Padat Simbol & Whitespace)**: `1 karakter ≈ 0.31 token` (karakter dibagi 3.2). Deteksi berdasarkan markdown block ``` atau karakter sintaksis intensif (`{`, `}`, `=>`, `const`, `import`).
5. **Safety Margin**: Seluruh estimasi ditambahkan **buffer 15%** sebagai pengaman dari deviasi tokenizer asli.

---

## Rencana Perubahan

### Backend Service & Layer Perhitungan

```mermaid
graph TD
    User([User Input]) -->|Ketik| UI[Input Bar Preview: Smart Heuristic]
    User -->|Kirim| IPC[ipcMain: agent:execute]
    IPC --> TM[Token Manager: Smart Heuristic]
    TM -->|Hitung Context| IPC
    IPC -->|Total > Limit - 8k?| Summarize{Perlu Rangkum?}
    Summarize -->|Ya| Comp[Auto-Summarize Chat Terlama]
    Summarize -->|Tidak| Send[Kirim Request ke OpenRouter]
    Comp --> Send
    Send -->|Streaming Chunk Last| OP[openrouter-provider.ts]
    OP -->|Ekstrak usage| CS[conversation-service.ts]
    CS -->|Simpan input_tokens & output_tokens| DB[(SQLite Database)]
```

#### [NEW] [token-manager.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/services/token-manager.ts)

Layanan utilitas untuk menghitung estimasi token secara offline menggunakan algoritma Smart Heuristic:

- Fungsi `estimateTokens(text: string): number` untuk mendapatkan jumlah token estimasi berdasarkan jenis teks (English, Indonesia, CJK, Code).
- Fungsi `estimateMessageTokens(messages: any[]): number` untuk mengestimasi total token dari array pesan (termasuk format JSON role & content).
- Fungsi `getModelContextLimit(modelId: string): number` yang mengembalikan batas maksimum jendela konteks model target (default 128.000 token jika model tidak terdaftar, atau limit spesifik seperti 200.000 untuk Gemini/Claude).

#### [MODIFY] [openrouter-provider.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/providers/openrouter-provider.ts)

- Memastikan parsing streaming response mengekstrak objek `usage` dari chunk terakhir SSE OpenRouter:
  ```json
  "usage": {
    "prompt_tokens": 194,
    "completion_tokens": 2,
    "total_tokens": 196
  }
  ```
- Mengirimkan data `usage` ini kembali ke pemanggil (IPC handler / Agent runtime) bersama dengan teks respons lengkap.

#### [MODIFY] [conversation-service.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/services/conversation-service.ts)

- Mengubah fungsi `loadHistory` agar dapat memuat hingga 100 pesan terakhir (bukan dibatasi ke 20) agar sistem memiliki cukup data untuk mendeteksi kelebihan token dan memicu perangkuman.
- Memastikan fungsi `saveMessage` menyimpan nilai `input_tokens` dan `output_tokens` yang akurat (yang diperoleh dari response OpenRouter) ke dalam database SQLite.
- Menyediakan penanda khusus (_flag_) pada database/tabel percakapan untuk mengidentifikasi pesan berjenis ringkasan sejarah percakapan (`is_summary` atau sejenisnya).

#### [MODIFY] [ipc.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/ipc.ts)

- Memperbarui alur eksekusi di `agent:execute`:
  1. Dapatkan limit `contextWindow` model target dari `token-manager`.
  2. Hitung estimasi token untuk `systemPrompt` dan pesan baru user menggunakan `token-manager.estimateTokens()`.
  3. Muat riwayat percakapan panjang (100 pesan) dan hitung estimasi total token.
  4. Periksa apakah total estimasi token melebihi batas model (dikurangi cadangan output 8.000 token).
  5. Jika melebihi batas:
     - Ambil bagian tertua dari riwayat percakapan yang menyebabkan overflow.
     - Panggil model aktif saat itu secara asinkron untuk merangkum bagian percakapan lama tersebut secara padat.
     - Simpan hasil rangkuman ke database dengan penanda khusus.
     - Bangun kembali payload percakapan terkompresi: `[System Prompt] + [Rangkuman] + [Sisa Pesan Terbaru yang Muat] + [Pesan User Baru]`.
  6. Kirim payload ke OpenRouter.
  7. Setelah respons selesai, simpan jumlah token asli (dari response `usage`) ke database SQLite.

---

## Rencana Verifikasi

### Uji Coba Manual & Otomatis

1. **Verifikasi Smart Heuristic**:
   - Uji fungsi `estimateTokens` dengan sampel teks bahasa Inggris, Indonesia, CJK, dan potongan kode program. Bandingkan hasil estimasi dengan token asli (menguji akurasi & deviasi yang masih dalam batas buffer 15%).
2. **Verifikasi Parsing Token OpenRouter (Post-Send)**:
   - Jalankan request ke OpenRouter dalam mode streaming.
   - Periksa console logs untuk memastikan objek `usage` pada chunk terakhir ter-parse dengan benar dan tercatat di database SQLite pada baris pesan yang bersangkutan.
3. **Pengujian Kompresi Konteks (Auto-Summarization)**:
   - Ubah sementara batas limit model menjadi sangat kecil di `token-manager.ts` (misal 3.000 token).
   - Kirimkan beberapa pesan panjang berisi potongan kode program untuk melampaui limit.
   - Verifikasi di log Electron bahwa sistem mendeteksi kelebihan token, memicu pemanggilan summarize menggunakan model aktif, dan mengirimkan ringkasan beserta pesan baru ke model target dengan sukses.
