# ISSUES — MyAgent Development Tracking (Local Reference Only)

> Dokumen ini adalah referensi lokal untuk tracking issue dan investigasi teknis yang sedang berjalan. Rencana jangka panjang, spesifikasi fitur, dan status fase pengembangan telah dicatat secara terpusat di [PRD.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/PRD.md) dan [AGENTS.md](file:///Users/laluibnu/Ngoding/personal/MyAgent/AGENTS.md).

---

## ISSUE-041: Fitur Fase 1C (Optimasi) - Sinkronisasi Budget Konteks Fallback & Pelacakan Penggunaan Model

**Status:** 🔲 BELUM DIKERJAKAN (Ditunda untuk dioptimasi nanti)

**Deskripsi & Root Cause:**
Saat model utama mengalami gangguan dan sistem melakukan failover ke model fallback, payload obrolan yang sudah disiapkan untuk model utama (misalnya Model A dengan limit 200k) langsung dikirim ke model fallback (misalnya Model B dengan limit 128k). Hal ini berisiko memicu error _context length exceeded_ dari provider API fallback jika ukuran payload melebihi limit barunya.
Selain itu, database `conversations` saat ini tidak merekam jenis model/provider yang sebenarnya memproses turn tersebut, sehingga UI tidak dapat memantau dan menampilkan metadata model usage/fallback secara transparan.

**Detail Teknis & Berkas Terdampak:**

- **`src/main/agent/agent-runtime.ts`**: Perlu ditambahkan logika penanganan error _reactive-first_ (`isContextExceededError`) di dalam `generateWithFallback`. Jika error terdeteksi, lakukan kompresi/pemotongan payload menggunakan summarizer lalu lakukan _retry_.
- **`src/main/db.ts`**: Migrasi `022_add_model_and_provider_to_conversations` untuk menambahkan kolom `model_id` dan `provider_id` pada tabel `conversations`.
- **`src/main/services/conversation-service.ts`**: Modifikasi `saveMessage` agar menyimpan model dan provider yang sukses memproses pesan.
- **`src/renderer/src/components/chat/MessageActions.tsx` & `useChatHistory.ts`**: Tampilkan model name dan token usage di sebelah bubble chat, serta tag `(Fallback)` jika model pemroses berbeda dengan model aktif di UI.

**Rencana Solusi:**

1. Gunakan pendekatan **Hybrid (Reactive-First + Safety Net)** untuk menangkap error _context limit_ dari fallback provider, memicu kompresi payload secara dinamis, dan melakukan _retry_ satu kali.
2. Tambahkan kolom database dan perbarui service penyimpanan pesan.
3. Tampilkan metadata model usage dan status fallback pada gelembung obrolan asisten di UI.
