# ISSUES — MyAgent Development Tracking (Local Reference Only)

> Dokumen ini adalah referensi lokal untuk tracking issue dan investigasi teknis yang sedang berjalan. Rencana jangka panjang, spesifikasi fitur, dan status fase pengembangan telah dicatat secara terpusat di [PRD.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/PRD.md) dan [AGENTS.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/AGENTS.md).

---

## ISSUE-032: Penanganan Error 400 Content-Blocked pada AgentRouter API

**Status:** 🔲 BELUM DIKERJAKAN (Lokal commit sudah dilakukan, rencana dilanjutkan besok di device berbeda)

**Deskripsi:**
Model DeepSeek yang digunakan via AgentRouter.org sering mengalami error `400 - {"error":{"code":"content-blocked", ...}}`. Hal ini disebabkan oleh filter moderasi konten (content moderation) dari upstream gateway (Tiongkok/DeepSeek) yang sangat sensitif dan agresif terhadap kata-kata atau frasa tertentu dalam Bahasa Indonesia.

### Status Konektivitas & API Integrasi Saat Ini:
* **Hit API List Models Berhasil (Sukses 🟢):** Endpoint `/v1/models` pada AgentRouter berhasil di-hit secara sempurna, mengembalikan seluruh daftar model yang tersedia (termasuk model `deepseek-v4-flash`). Integrasi UI dropdown model juga telah memetakan model-model ini dengan benar.
* **Autentikasi & Headers Berhasil (Sukses 🟢):** Konfigurasi API Key (`agentrouter-api-key`) dan custom headers (seperti `Originator`, `User-Agent`, dan `Version`) telah divalidasi dan diterima dengan sukses oleh gateway AgentRouter tanpa mengalami kendala autentikasi.
* **Koneksi HTTP Chat Completions Berhasil (Sukses 🟢):** Endpoint `/v1/chat/completions` berhasil merespons koneksi dengan HTTP status `200 (Success)` selama pesan input tidak mengandung kata-kata atau frasa yang dinilai sensitif oleh sistem moderasi konten hulu.

### Analisis Root Cause (Why):
1. **Pemicu Blokir System Prompt Default:**
   - System prompt default MyAgent dalam Bahasa Indonesia memicu pemblokiran karena mengandung kata:
     - `mengerjakan`
     - `menjelajahi`
     - `(belum ada)` (penggunaan kurung pada frasa ini memicu deteksi kecurigaan bypass, sedangkan `belum ada` tanpa kurung sukses)
2. **Pemicu Blokir Chat Input/History:**
   - Gateway secara eksplisit memblokir kata atau frasa:
     - `indonesian`
     - `bahasa [kata apa pun]` (misalnya: `bahasa indonesia`, `bahasa inggris`, `bahasa melayu`, bahkan `bahasa abc`, `bahasa kucing` - kata `bahasa` yang diikuti karakter/kata lain langsung memicu blokir)
     - `deepseek`, `seek`, `joke`
     - `whatsup bro`, `bantu hari`, `gua dengan`

### Rencana Solusi:
Untuk memastikan kestabilan koneksi AgentRouter dengan Bahasa Indonesia, berikut adalah langkah penyelesaian:

1. **Gunakan System Prompt Bahasa Inggris khusus untuk AgentRouter:**
   - Jika provider aktif adalah `agentrouter`, MyAgent akan mengubah system prompt ke bahasa Inggris sepenuhnya (menghindari kata `mengerjakan`, `menjelajahi`, `(belum ada)`).
   - Di dalam system prompt bahasa Inggris tersebut, instruksikan AI untuk membalas dalam bahasa yang digunakan oleh user (termasuk Bahasa Indonesia), namun instruksikan juga agar AI menghindari kata-kata sensitif yang diblokir dalam responnya (seperti `indonesian` -> ganti dengan `Indonesian language` atau menggunakan ejaan lain).

2. **Sanitasi Chat Input (Filter User Prompt & History):**
   - Tingkatkan fungsi `sanitizeForAgentRouter` di [agentrouter-provider.ts](file:///Users/laluibnu/Ngoding/personal/MyAgent/src/main/providers/agentrouter-provider.ts) untuk mendeteksi dan memotong/mengganti frasa yang diblokir sebelum dikirim ke API:
     - Ganti kata `bahasa indonesia` -> `bhs. Indonesia` atau `Bahasa Indonesia` (tanpa kata 'bahasa' jika memungkinkan, langsung saja `Indonesia`).
     - Ganti kata `indonesian` -> `Indonesian` (dengan bypass homoglyph atau ejaan alternatif).
     - Lakukan pengaburan kata `mengerjakan` -> `melakukan` / `mengerja-kan` jika muncul di chat history/input.
     - Lakukan pengaburan kata `menjelajahi` -> `mengeksplorasi`.
     - Ubah `(belum ada)` -> `(none)` atau `(belum tersedia)`.

3. **Verifikasi:**
   - Jalankan script pengujian di folder `scratch/` untuk memastikan bypass sukses sebelum di-build.
   - Lakukan compile typecheck (`bun run typecheck`) dan build (`bun run build`) untuk memvalidasi performa aplikasi Electron.
