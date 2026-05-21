Searched for "conversation.list"
Searched for "list("
Searched for "conversations"
Viewed conversation-service.ts:15-60
Searched for "loadHistory"
Searched web: "context window switching llm client side history sliding window"

Cara kerja *context window* pada LLM saat terjadi pergantian model (*model switching*) di dalam satu sesi percakapan yang sama memiliki beberapa aspek mekanis yang menarik.

Berikut adalah penjelasan mendalam tentang apa yang terjadi di balik layar, baik secara teori maupun implementasi riil pada industri LLM (seperti OpenAI, Gemini, dan Anthropic).

---

### Konsep Dasar: LLM API bersifat *Stateless*

Sebelum membahas skenario Anda, penting untuk dipahami bahwa **hampir semua API LLM (OpenAI, Gemini, OpenRouter) bersifat *stateless* (tidak menyimpan status)**.

Artinya, server LLM tidak mengingat apa yang Anda katakan 5 menit yang lalu. Setiap kali Anda mengirim pesan baru, aplikasi client (seperti MyAgent) harus mengirimkan **seluruh riwayat percakapan** kembali ke API.

---

### Skenario 1: Beralih dari Model A (128k) ke Model B (1000k)
> *Kondisi awal: Penggunaan di Model A mencapai 10% (12.8k tokens).*

Ketika Anda mengganti model ke Model B di sesi yang sama:

1. **Tokenisasi Ulang (*Re-tokenization*)**:
   Setiap keluarga model memiliki **Tokenizer**-nya sendiri (misalnya, OpenAI menggunakan *tiktoken* `cl100k_base` atau `o200k_base`, Llama menggunakan *LlamaTokenizer*, dan Gemini menggunakan *SentencePiece*). Teks riwayat Anda yang tadinya setara 12.8k token di Model A akan di-tokenisasi ulang oleh tokenizer Model B. Jumlah token akhirnya mungkin akan sedikit bergeser (misal menjadi 12k atau 13.5k token) tergantung seberapa efisien tokenizer baru membaca teks tersebut.
2. **Kapasitas Konteks Baru**:
   Karena limit Model B sangat besar (1.000k tokens / 1 juta tokens), riwayat percakapan ~12.8k token tersebut sekarang hanya akan memakan sekitar **1.28%** dari total kapasitas context window Model B.
3. **Dampak pada Performa**:
   Transisi ini akan berjalan **sangat mulus**. Model B memiliki sisa ruang kosong yang melimpah (~987k token) untuk membaca pesan baru Anda, menggunakan *tools* (agentic loop), dan menghasilkan respon yang sangat panjang.

---

### Skenario 2: Beralih dari Model B (1000k) ke Model A (128k)
> *Kondisi awal: Percakapan berlanjut di Model B hingga memakan 10% kapasitasnya (100k tokens).*

Ketika Anda beralih kembali ke Model A (limit 128k) di sesi yang sama, situasinya menjadi lebih kritis:

1. **Kepadatan Konteks Tinggi**:
   Riwayat percakapan sebesar 100k token akan dikirimkan ke Model A. Setelah di-tokenisasi ulang untuk Model A, data tersebut akan memakan sekitar **78%** dari total kapasitas 128k token milik Model A.
2. **Dampak pada Performa & Biaya**:
   * **Kecepatan**: Waktu respons pertama model (*Time to First Token* / TTFT) akan terasa lebih lambat. Model A harus memproses kalkulasi *attention mechanism* untuk 100k token secara sekaligus sebelum mulai mengetik jawaban.
   * **Sisa Ruang**: Model A hanya memiliki sisa ruang sebesar ~28k token. Jumlah ini harus dibagi untuk prompt baru Anda dan jawaban yang akan dihasilkan oleh Model A.
   * **Biaya**: Setiap kali Anda mengirim chat baru, Anda harus membayar biaya input token sebesar 100k token karena riwayat tersebut selalu dikirim berulang-ulang.

3. **Apa yang terjadi jika melebihi limit? (Misal riwayat bertumbuh hingga 150k token di Model B, lalu pindah ke Model A)**:
   * **Kasus Tanpa Pengelolaan (API Error)**: Jika sistem mengirimkan seluruh 150k token secara mentah ke Model A, API Model A akan langsung menolak request tersebut dan mengembalikan error `400 Bad Request: Context window exceeded`.
   * **Kasus Dengan Pengelolaan di MyAgent**: Di dalam codebase MyAgent saat ini, pemuatan riwayat dibatasi pada **20 pesan terakhir** via fungsi `loadHistory(projectId, agentId, 20)`.
     * Jika 20 pesan terakhir tersebut berukuran total < 128k token, perpindahan model akan sukses, tetapi pesan-pesan sebelum 20 pesan terakhir tersebut akan "hilang" dari ingatan Model A (terpotong).
     * Jika 20 pesan terakhir tersebut tetap melebihi 128k token (misal karena ada lampiran file besar atau output eksekusi tool panjang), aplikasi akan error kecuali jika diimplementasikan mekanisme pemangkasan yang lebih agresif.

---

### Referensi Cara Kerja Real di Industri

Aplikasi kelas industri (seperti ChatGPT Web, Claude.ai, atau LangChain) menggunakan beberapa teknik khusus untuk menangani transisi konteks ini secara dinamis:

#### 1. Sliding Window (Jendela Geser) berbasis Tokenizer
Sistem tidak memotong berdasarkan jumlah pesan (seperti aturan *max 20 pesan* di MyAgent), melainkan menghitung total token secara dinamis menggunakan library tokenizer lokal (seperti `tiktoken` di sisi Node.js).
* **Mekanisme**: Jika total token riwayat melebihi limit model target (dikurangi cadangan output sebesar 4k-8k token), sistem akan memotong pesan paling tua satu per satu dari antrean hingga total token muat di dalam limit model.
* **Prioritas Instruksi**: *System Prompt* (instruksi awal agen) **tidak pernah boleh dipotong**. Sistem akan mempertahankan *System Prompt* di baris teratas, memotong percakapan di bagian tengah (pesan lama), dan menyertakan pesan-pesan terbaru.

#### 2. Model Routing & Context Compression
Pada sistem agen multi-model, terdapat mekanisme kompresi:
* **Summarization**: Ketika riwayat chat terlalu panjang, sistem secara otomatis meminta model yang murah (seperti GPT-4o-mini) untuk merangkum percakapan lama menjadi satu paragraf ringkas, lalu menggantikan pesan-pesan lama tersebut dengan rangkuman tersebut untuk menghemat ruang jendela konteks.
* **Retrieval-Augmented Generation (RAG) untuk Memori**: Alih-alih mengirim seluruh riwayat, pesan-pesan lama diubah menjadi *vector embedding* dan disimpan ke database. Hanya riwayat yang paling relevan dengan pertanyaan user saat ini yang ditarik dan disisipkan ke dalam konteks.
