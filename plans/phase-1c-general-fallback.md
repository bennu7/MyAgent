# PLAN-1C: General Model Fallback & Host Health Tracker

Dokumen ini menjelaskan rencana implementasi detail untuk **Phase 1C: General Model Fallback & Host Health Tracker** secara terisolasi dan mandiri, guna meningkatkan keandalan (_reliability_) sistem sebelum melangkah ke Phase 2 (Multi-Agent).

---

## Masalah & Kebutuhan

1. **Single Point of Failure**: Jika host API LLM provider (misalnya OpenRouter atau OpenCode) down atau mengalami gangguan (_congested_), eksekusi agen langsung gagal tanpa adanya mekanisme pengalihan otomatis (_auto-failover_) ke model/provider cadangan.
2. **Ketiadaan Metrik Kesehatan**: Kita belum memiliki pelacakan data real-time mengenai performa provider, sehingga sistem tidak bisa mengambil keputusan perutean (_routing decisions_) berdasarkan kestabilan koneksi host saat itu.

---

## Solusi & Perubahan yang Diusulkan

### 1. Host Health Tracker (`host-health-tracker.ts`) [NEW]

Membuat kelas tracker ringan dalam memori (_in-memory tracker_) untuk memantau kesehatan host:

- Menyimpan rata-rata durasi respons (_average response time_) dari 5 panggilan terakhir per host.
- Menyimpan tingkat keberhasilan (_success rate_) dari 10 panggilan terakhir per host.
- Mengekspos fungsi `isHostHealthy(providerId: string): boolean` yang mengembalikan `false` jika tingkat keberhasilan di bawah ambang batas (misalnya 70%) atau response time melebihi batas toleransi.

### 2. General Model Fallback di Agent Runtime (`agent-runtime.ts`)

- Ketika `AgentRuntime` menangani pemanggilan LLM dan menangkap error (seperti HTTP 500, Rate Limit 429, atau timeout):
  - Sistem mencatat kegagalan tersebut ke `HostHealthTracker`.
  - Jika host terdeteksi tidak sehat, runtime secara otomatis mendeteksi model fallback umum yang telah dikonfigurasi pengguna di Settings.
  - Memulai ulang giliran eksekusi (_retry turn_) dengan model fallback tersebut tanpa membatalkan sesi pengguna secara keseluruhan.

### 3. Settings UI (`VisionFallbackSettings.tsx` & `AIProvidersSettings.tsx`)

- Menambahkan opsi konfigurasi **"General Fallback Model"** di Settings Modal, sehingga pengguna dapat memilih model cadangan global (misalnya `gemini-3-flash` atau model OpenAI kustom) yang akan otomatis dipicu jika model utama mati.

---

## Rencana Verifikasi

### Pengujian Unit (Automated Tests)

- Membuat test file `src/main/agent/__tests__/host-health-tracker.test.ts` untuk menguji:
  - Pelacakan response time dan success rate.
  - Penentuan status kesehatan host (healthy vs unhealthy).
- Membuat integration test di `agent-runtime.ts` untuk mensimulasikan kegagalan panggilan LLM pertama dan memastikan failover ke model fallback umum berhasil dieksekusi secara otomatis.

### Verifikasi Manual

- Daftarkan provider tiruan (atau gunakan provider dengan API key salah) sebagai model utama.
- Kirim pesan di chat.
- Pastikan di terminal log tercetak peringatan failover, dan eksekusi dialihkan ke general fallback model pilihan Anda tanpa memunculkan error crash di UI.
