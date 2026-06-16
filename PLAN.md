# MyAgent — Implementation Roadmap & Status Tracker

> Last updated: 16 Juni 2026

Dokumen ini melacak status implementasi fitur, pembagian fase pengembangan, serta referensi berkas rancangan detail (_specifications_) di MyAgent.

---

## Phase Status Overview

| Phase        | Feature                                 | Status      | Specification / Details                                                                                                        |
| ------------ | --------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Phase 0A** | Task Classification                     | ✅ DONE     | `classifyTaskIntent` & model recommendation                                                                                    |
| **Phase 0B** | Model Routing by Complexity             | ✅ DONE     | `resolveExecutionModel()`                                                                                                      |
| **Phase 1A** | Worker System Prompt & Tool Subset      | ✅ DONE     | Filter `agents.tools` & system prompt builder                                                                                  |
| **Phase 1B** | Dual-Perspective Review                 | ✅ DONE     | Injected in system prompt                                                                                                      |
| **Phase 1C** | General Model Fallback & Health Tracker | 📋 TODO     | [phase-1c-general-fallback.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/phase-1c-general-fallback.md)       |
| **Phase 2A** | Orchestrator-Worker Sequential Pipeline | 📋 TODO     | [phase-2a-orchestrator-worker.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/phase-2a-orchestrator-worker.md) |
| **Phase 2B** | Parallel Worker Execution               | 🔜 FUTURE   | Direncanakan setelah Phase 2A stabil                                                                                           |
| **Phase 3A** | Artifact System (What & Why)            | 📋 PLANNING | [artifact-system.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/artifact-system.md)                           |
| **Phase 4A** | Ask Mode & Debug Mode                   | 📋 PLANNING | [ask-debug-mode.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/ask-debug-mode.md)                             |
| **Vision**   | Vision Fallback & Memory Optimization   | ✅ DONE     | Disk storage, hash description cache, image canvas compression                                                                 |

> [!NOTE]
> Fitur visualisasi rich preview **Mermaid Diagram** dan penanganan timeout/vision fallback secara penuh kini **sudah selesai secara keseluruhan** dan telah diintegrasikan langsung ke dalam runtime & UI renderer. Rencana spek Mermaid sebelumnya telah ditutup.

---

## Completed Features (Detail & Files)

### 1. Task Classification & Model Routing (Phase 0A & 0B)

- **Deskripsi**: Mengklasifikasikan jenis tugas pengguna berdasarkan pola teks dan mengalihkan perutean model secara dinamis (Fast, Standard, Powerful).
- **Berkas Terkait**:
  - [search-read-quota.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/search-read-quota.ts): Klasifikasi intent tugas.
  - [agent-runtime.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/agent-runtime.ts): Integrasi `resolveExecutionModel()` dan penimpaan model (_model override_).

### 2. Multi-Agent & Worker Foundation (Phase 1A & 1B)

- **Deskripsi**: Dukungan pemuatan prompt asisten kustom dari database SQLite, penyaringan tool berdasarkan hak akses per-agen, dan penyuntikan sudut pandang ganda (_dual-perspective review_) sebelum eksekusi.
- **Berkas Terkait**:
  - [system-prompt-service.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/services/system-prompt-service.ts): Pemuatan system prompt dari DB & Dual-perspective templates.
  - [agent-runtime.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/agent-runtime.ts): Filter tools berdasarkan kolom JSON `agents.tools`.

### 3. Vision Fallback & Memory Storage Optimization

- **Deskripsi**: Penyimpanan lampiran fisik ke disk lokal (`~/.myagent/attachments/`), caching deskripsi gambar berbasis hash SHA-256 untuk menghindari pemanggilan redundan, dan kompresi canvas di UI renderer.
- **Berkas Terkait**:
  - [conversation-service.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/services/conversation-service.ts): Penyimpanan file attachment ke disk.
  - [agent-runtime.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/agent-runtime.ts): Pencarian deskripsi cache & bypass untuk prompt spesifik.

---

## Pending Features & Specs (plans/ Folder)

1. **Phase 1C: General Model Fallback**
   - **Tujuan**: Mencegah kegagalan total dengan mendeteksi kegagalan host API dan melakukan failover otomatis ke model fallback umum.
   - **Spec**: [phase-1c-general-fallback.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/phase-1c-general-fallback.md)

2. **Phase 2A: Orchestrator-Worker Sequential Pipeline**
   - **Tujuan**: Melakukan pembagian tugas (_task decomposition_) ke instansi runtime terpisah secara sekuensial dengan hak akses terbatas (_downscoped permissions_).
   - **Spec**: [phase-2a-orchestrator-worker.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/phase-2a-orchestrator-worker.md)

3. **Phase 3A: Artifact System**
   - **Tujuan**: Menyediakan visualisasi pratinjau kaya terpisah untuk dokumen plans, markdown, patch, dan visualisasi lainnya di sidebar.
   - **Spec**: [artifact-system.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/artifact-system.md)

4. **Phase 4A: Ask Mode & Debug Mode**
   - **Tujuan**: Menyediakan filter read-only tool untuk Ask Mode dan hypothesis-driven debug loops (instrumentation injection & auto-cleanup) untuk Debug Mode.
   - **Spec**: [ask-debug-mode.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/plans/ask-debug-mode.md)

---

## Open Questions Tracker

1. **UI Cost Indicator**: Apakah perkiraan biaya penggunaan token per giliran (_turn_) perlu ditampilkan ke pengguna secara visual sebelum atau setelah konfirmasi aksi?
2. **Failover Banner**: Saat failover terjadi ke model cadangan, apakah sistem harus menampilkan banner pemberitahuan kecil di chat UI?
