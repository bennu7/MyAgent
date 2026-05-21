# Alur Kerja Aplikasi (Application Flowchart) - MyAgent

Dokumen ini mendeskripsikan diagram alur (_flowchart_) arsitektur dan siklus hidup eksekusi dalam aplikasi **MyAgent**. Diagram ini menggambarkan bagaimana proses Renderer (React UI) berkomunikasi dengan proses Main (Electron) untuk menjalankan _Agentic Loop_ (ReAct) menggunakan berbagai AI Model dan _Tools_.

---

## 1. Diagram Alur Utama (Main Architecture & Runtime Flow)

Berikut adalah diagram alur interaksi antara **User**, **Renderer Process**, dan **Main Process** (termasuk Agentic Loop dan Database):

```mermaid
graph TD
    %% Nodes
    User([User]) -->|1. Input Goal / Chat| UI[Renderer: React UI]

    UI -->|2. window.api.agent.execute| IPC[IPC Bridge / Preload]
    IPC -->|3. Invoke Handler| Main[Main Process: AgentRuntime]

    subgraph Context_Builder ["Context Builder"]
        Main -->|4a. Load History| DB[(SQLite Database)]
        Main -->|4b. Read Memory & Architecture| WS[".workspace/ Folder"]
    end

    subgraph Agentic_ReAct_Loop ["Agentic ReAct Loop (Looping max 20x)"]
        Main -->|5. Compile System Prompt| Gateway[ProviderGateway]
        Gateway -->|6. Request Completion| LLM[AI Provider: Gemini / OpenRouter]
        LLM -->|7. Response / Tool Calls| Gateway

        Gateway -->|8. Evaluate Response| Decision{Apakah Tool Call?}

        Decision -->|Ya| Safety{Safety & Path Check}
        Safety -->|Lolos| ExecTool[Execute Tool: Git/FS/Terminal]
        Safety -->|Gagal / Perlu Approval| UserAppr[Minta Approval User]

        ExecTool -->|9. Tool Result| LoopBack[Masukkan Result ke Konteks]
        UserAppr -->|Disetujui| ExecTool
        UserAppr -->|Ditolak| LoopBack

        LoopBack -->|Iterasi Berikutnya| Gateway

        Decision -->|Tidak / Final Answer| ArtifactDetect{Deteksi Artifact?}
    end

    ArtifactDetect -->|Ya| SaveArtifact[Simpan ke .workspace/artifacts/ & DB]
    ArtifactDetect -->|Tidak| FinalOutput[Final Text Response]

    SaveArtifact --> FinalOutput
    FinalOutput -->|10. Stream / Return Result| UI
    UI -->|11. Render Markdown & Mermaid| User
```

---

## 2. Penjelasan Alur (Flow Steps Description)

### Langkah 1: Input dan Inisiasi Workspace

- **User** memilih/membuat project di aplikasi desktop.
- User menulis perintah atau tujuan (_Goal_) di Chat Panel (misal: _"Tolong buatkan plan untuk migrasi database"_).

### Langkah 2: Menjembatani Renderer & Main Process

- React Frontend memicu IPC Handler melalui Preload Script `window.api.agent.execute`. Ini menjaga keamanan dengan mencegah React mengakses filesystem secara langsung.

### Langkah 3 & 4: Pembangunan Konteks (Context Building)

- `AgentRuntime` di proses Main membaca riwayat percakapan sebelumnya dari database **SQLite**.
- Runtime juga membaca file memori lokal di folder `.workspace/memory.md` dan `.workspace/architecture.md` untuk memahami aturan atau pola pengodean projek.
- Semuanya dikompilasi menjadi satu instruksi utuh (_System Prompt_).

### Langkah 5 & 6: Provider Gateway & Model AI

- Permintaan dikirim ke **ProviderGateway** yang meneruskan payload ke provider aktif (seperti Google Gemini atau OpenRouter).
- Model AI memproses instruksi dan merespons dengan jawaban final atau meminta pemanggilan perkakas (_tool call_).

### Langkah 7, 8, & 9: Siklus ReAct (Reasoning and Acting)

- Jika model AI meminta _tool call_ (contoh: membaca file atau menjalankan status git):
  1. **Safety Layer** memeriksa apakah path file berada di dalam project root (mencegah _path traversal_).
  2. Jika perintah berpotensi merusak atau membutuhkan persetujuan, sistem akan memunculkan opsi konfirmasi ke pengguna.
  3. Perkakas dieksekusi, dan hasilnya dikirim kembali ke model AI untuk iterasi berikutnya.
- Siklus ini dapat berjalan berulang kali (maksimal 20 kali) hingga AI menemukan solusi akhir.

### Langkah 10 & 11: Penyimpanan dan Rendering

- Setelah selesai, jika AI menghasilkan pola berkas/struktur dokumen tertentu (seperti kode Mermaid atau file Markdown besar), sistem akan mengekstraknya sebagai **Artifact**.
- Hasil akhir dikirim kembali ke **Renderer Process** untuk ditampilkan secara estetis menggunakan syntax highlighting dan rendering grafis Mermaid, serta menyimpan riwayat percakapan terbaru ke database SQLite.
