# PLAN-2A: Sequential Multi-Agent Pipeline

Dokumen ini menjelaskan arsitektur baru untuk **Phase 2A: Orchestrator-Worker Pipeline** yang telah disempurnakan berdasarkan rekomendasi arsitektur dari GLM-5.1.

---

## Arsitektur & Perubahan Kunci

### 1. Desain Decoupled Runtime (`OrchestratorCoordinator` & New `AgentRuntime` Instance)

Untuk menjamin isolasi penuh pada context window dan streaming, Worker tidak dijalankan sebagai fungsi internal `AgentRuntime` yang sama.

- Kita membuat kelas baru `OrchestratorCoordinator` di berkas `orchestrator-coordinator.ts` [NEW].
- Saat Planner (Orchestrator) mendelegasikan subtask, `OrchestratorCoordinator` akan membuat instansi baru dari `AgentRuntime` khusus untuk Worker tersebut:
  ```typescript
  const workerRuntime = new AgentRuntime()
  ```
- Instansi ini dijalankan dengan model cepat (misalnya Flash), prompt worker minimal, dan hanya memuat data file spesifik yang dibutuhkan (bukan riwayat percakapan aslinya).

### 2. Eksekusi Berurutan (Strictly Sequential Execution)

- Pada versi pertama Phase 2A ini, subtask akan dieksekusi secara berurutan (_strictly sequential_):
  ```
  Planner decomposes -> Worker 1 executes -> Worker 1 result -> Worker 2 executes -> Synthesize Final
  ```
- Ini menghilangkan kompleksitas penanganan streaming concurrent dan konflik _race-condition_ saat menulis file yang sama di disk.

### 3. Skema Izin Terbatas untuk Worker (Permission Downscoping)

- Worker (menggunakan model cepat/murah) **tidak akan mewarisi** izin penuh dari Orchestrator.
- Kita menetapkan subset izin yang aman (`filesystem` create/patch saja, tidak boleh delete; `terminal` whitelist commands; `web` disabled). Jika Worker butuh izin lebih tinggi, ia harus melakukan eskalasi meminta persetujuan Orchestrator.

### 4. Safety Net untuk JSON Parsing (3-Layer Parsing)

Untuk mencegah error parser JSON saat Planner memecah tugas, kita terapkan 3 layer pengurai:

- **Layer 1**: Strict JSON Schema Validation.
- **Layer 2**: Regex-based loose parsing (ekstraksi daftar tugas berbasis poin).
- **Layer 3**: _Graceful Degradation_ — jika Planner gagal memecah subtask menjadi format JSON valid, sistem otomatis beralih mengeksekusi prompt secara normal di single-agent loop tanpa memicu crash.

### 5. Matriks Pemulihan Error (Error Recovery Matrix)

| Skenario Error           | Strategi Pemulihan (_Recovery Strategy_)                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| Worker Timeout           | Ganti ke model fallback cadangan sekali, jika masih gagal tandai subtask sebagai _failed_.    |
| Planner Gagal Decompose  | Lakukan _graceful degradation_ kembali ke eksekusi asisten tunggal (_single-agent fallback_). |
| Hasil Worker Tidak Valid | Kirim ulang ke Worker sekali dengan instruksi perbaikan konteks.                              |
| Konflik Penulisan Berkas | Dihindari melalui eksekusi berurutan sekuensial.                                              |

---

## Rencana Langkah & Target

- **Langkah 1**: Integrasi berkas `orchestrator-coordinator.ts` dan tipe data `WorkerResult`.
- **Langkah 2**: Modifikasi system prompt dan filter tool-whitelist per jenis worker.
- **Langkah 3**: Penerapan 3-layer parsing dan graceful degradation ke single-agent.
- **Langkah 4**: Integrasi UI gelembung chat dengan progress accordion subtask.
