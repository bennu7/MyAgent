# Analisa Final: Multi-Provider Agent Orchestration Plan

> **Status**: Selesai
> **Dokumen yang dianalisa**:
>
> - [PLAN-MULTI-AGENT-ORCHESTRATION.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/PLAN-MULTI-AGENT-ORCHESTRATION.md)
> - [PLAN-MULTI-AGENT-ORCHESTRATION-next.md](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/PLAN-MULTI-AGENT-ORCHESTRATION-next.md)

---

## Executive Summary

Kedua plan ini **secara konseptual solid dan well-researched**. Arsitektur 2-Tier Flat (Planner → Worker) dan operational policies (dual-perspective review, tool call budget, fallback chain) sangat aligned dengan best practices dari Anthropic, OpenAI, dan LangGraph.

**Namun**, setelah deep-dive ke codebase saat ini, ada **gap signifikan** antara apa yang plan asumsikan sudah ada vs realitas kode. Analisa ini menjabarkan gap tersebut dan merekomendasikan strategi eksekusi yang realistis.

---

## ✅ Yang Saya Setujui Sepenuhnya

### 1. Problem Statement — Akurat

> _"MyAgent saat ini adalah flat single-agent: satu model handle semua dari planning sampai eksekusi."_

**Konfirmasi dari kode**: `AgentRuntime.execute()` di [agent-runtime.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/agent-runtime.ts) memang single-entry, single-context, single-model per run. Semua 13+ tools, full history, dan raw tool results dikumpulkan dalam satu context thread.

### 2. Phased Approach — Tepat

Strategi "Phase 0 → Phase 1 → Phase 2" dari simple routing ke full orchestration **adalah pendekatan yang benar**. Phase 0 (task classification → model routing) memberikan value langsung tanpa breaking change.

### 3. Worker Types — Masuk Akal

Pembagian File Worker / Terminal Worker / Reasoning Worker sesuai dengan tool categories yang sudah ada di [tool-categories.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/tool-categories.ts):

- `read` + `write` → File Worker
- `terminal` → Terminal Worker
- semua tools → Reasoning Worker

### 4. Operational Policies (next.md) — Sangat Baik

Dual-Perspective Review, Tool Call Budget, Escalation Rules, Worker Result Contract — semua ini **critical untuk production quality** dan sering diabaikan di implementasi multi-agent naïf.

### 5. Context Compression untuk Worker — Penting

Prinsip "worker tidak tenggelam dalam history besar" sangat penting. Kode saat ini sudah punya `summarizer.ts` untuk context compression — ini bisa di-reuse untuk worker context preparation.

---

## ⚠️ Gap Kritis: Plan vs Realitas Kode

### Gap 1: Agent Config Tidak Terbaca oleh Runtime

> [!IMPORTANT]
> Tabel `agents` di DB sudah punya kolom `system_prompt`, `tools` (JSON), `model`, `role`, `permissions`, dan `safety_mode` — tapi **TIDAK SATUPUN yang dibaca oleh `AgentRuntime.execute()`**.

**Apa yang terjadi sekarang**:

- `buildSystemPrompt()` di [system-prompt-service.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/services/system-prompt-service.ts) **mengabaikan** `agents.system_prompt`
- `toolRegistry.list()` mengembalikan **semua tools** — kolom `agents.tools` tidak pernah difilter
- Model dipilih oleh user dari UI, bukan dari `agents.model`
- Seed agents (planner, executor, reviewer) di migration 002 adalah **dekorasi**

**Implikasi**: Sebelum bisa implementasi worker routing, kita harus **membuat runtime benar-benar membaca agent config dari DB**.

### Gap 2: IPC Coupling yang Ketat

> [!WARNING]
> `event.sender.send()` (Electron IPC) ter-hardcode di seluruh module — `agent-runtime.ts`, `agent-tool-dispatch.ts`, `agent-response-handler.ts`. Worker yang berjalan di background tidak bisa stream ke renderer lewat `event` yang sama.

**Implikasi**: Untuk Phase 1+ (worker context isolation), kita harus **extract IPC calls ke EventEmitter abstraction** agar worker bisa:

- Stream progress ke orchestrator (bukan langsung ke renderer)
- Berjalan tanpa Electron IPC event reference

### Gap 3: Tidak Ada Task/Execution Tracking

> [!IMPORTANT]
> Tidak ada tabel `tasks`, `execution_runs`, atau `agent_messages` di DB. Plan menyebut "Extend `tool_calls` DB table dengan `agent_tier` dan `parent_conversation_id`" — ini **tidak cukup**.

**Yang dibutuhkan**:

- Tabel `execution_runs` untuk tracking parent-child agent relationships
- Tabel `tasks` (atau subtask queue) untuk Phase 2 dependency resolution
- Inter-agent message protocol (plan menyebut `AgentMessage` di PRD tapi belum diimplementasi)

### Gap 4: Permission Flow Blocking

Saat ini permission system bersifat **UI-blocking** — agent loop berhenti total menunggu user approve/reject lewat modal. Worker yang berjalan autonomous di background **tidak bisa** meminta permission ke user.

**Solusi yang dibutuhkan**: Worker harus berjalan dalam mode `autonomous` (safety_mode dari DB agent config), atau orchestrator yang handle permission escalation.

### Gap 5: Singleton AgentRuntime

`AgentRuntime` adalah singleton (`export const agentRuntime = new AgentRuntime()`). Tidak ada mekanisme untuk menjalankan multiple agent loops secara paralel.

**Untuk Phase 2** (parallel workers), kita perlu refactor ke instance-based pattern atau spawn worker execution contexts yang independent.

---

## 🔍 Analisa Per-Phase

### Phase 0: Simple Task Routing ✅ DONE (SELESAI)

**Effort**: Kecil — bisa dikerjakan dalam 1-2 session
**Breaking Changes**: Tidak ada
**Value**: Langsung terasa — task sederhana akan lebih cepat dan murah

**Apa yang perlu diubah**:

| File                                                                                                              | Perubahan                                                                                         |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [search-read-quota.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/search-read-quota.ts) | Extend `classifyTaskIntent()` → return model tier recommendation                                  |
| [agent-runtime.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/agent-runtime.ts)         | Di `execute()`, resolve model tier → override `selectedModel` jika user mengaktifkan auto-routing |
| Agent Settings UI                                                                                                 | Toggle "Auto-route to fast model" + select fast/standard/powerful model                           |
| [ipc.d.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/packages/shared/src/types/ipc.d.ts)              | Tambah `workerModel` / `fastModel` ke agent config interface                                      |

**Catatan**: Plan menyebut `MODEL_BY_TASK` mapping — ini bagus, tapi harus **opt-in per agent**, bukan global. User mungkin ingin agent tertentu selalu pakai model kuat.

---

### Phase 1: Worker Context Isolation ✅ DONE

**Effort**: Sedang — 3-5 session
**Breaking Changes**: Perlu refactor IPC coupling
**Prerequisite**: Phase 0 selesai + IPC abstraction

**Apa yang perlu diubah (beyond plan)**:

| Komponen      | Plan Menyebut   | Yang Sebenarnya Perlu                                                                                                   |
| ------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Agent config  | "tambah `tier`" | **Buat runtime benar-benar baca `agents.tools` dan `agents.system_prompt` dari DB**                                     |
| IPC coupling  | Tidak disebut   | **Extract `event.sender.send()` ke EventEmitter** agar worker bisa berjalan headless                                    |
| System prompt | Tidak disebut   | **Extend `buildSystemPrompt()` untuk terima agent role/manifest** dan generate prompt yang berbeda per worker type      |
| Permission    | Tidak disebut   | **Worker harus bisa berjalan `autonomous`** — permission flow hanya untuk orchestrator level                            |
| DB schema     | "ALTER TABLE"   | **Migration baru**: `execution_runs` table + kolom `agent_tier` dan `parent_run_id` di `tool_calls` dan `conversations` |

---

### Phase 2: Full Orchestrator-Worker Pipeline ⚠️ SIGNIFICANT EFFORT

**Effort**: Besar — 5-10 session
**Breaking Changes**: Arsitektur baru di atas existing
**Prerequisite**: Phase 0 + Phase 1 selesai

**Risiko utama**:

1. **Dependency resolution** untuk subtask parallelism — ini non-trivial dan rawan deadlock
2. **Error propagation** — worker fail → orchestrator retry/escalate → user notification chain
3. **Cost explosion** — orchestrator call + N worker calls per user request. Tanpa cost tracking, user tidak tahu berapa yang terpakai

**Rekomendasi**: Jangan langsung ke Phase 2 setelah Phase 1. Evaluate Phase 1 dulu selama 1-2 minggu. Jika Phase 1 sudah menyelesaikan majority use case, Phase 2 mungkin premature.

---

## 📋 Rekomendasi Strategi Eksekusi

### Urutan yang Saya Rekomendasikan

```
Phase 0A: Task Classification + Model Recommendation (tanpa auto-switch) ✅ SELESAI
    └── Hanya tampilkan rekomendasi di UI, user masih pilih manual
    └── Low risk, bisa validasi accuracy classification

Phase 0B: Auto-routing (opt-in toggle) ✅ SELESAI
    └── Aktifkan auto-switch ke fast model untuk task sederhana
    └── User bisa override per-request

Phase 1A: IPC Abstraction Layer ✅ SELESAI
    └── Extract event.sender.send() ke EventEmitter pattern
    └── TIDAK mengubah behavior — pure refactor

Phase 1B: Agent Config Activation ✅ SELESAI
    └── Buat runtime membaca agents.tools, agents.system_prompt dari DB
    └── Tool filtering per agent
    └── Custom system prompt per agent role

Phase 1C: Worker Context Isolation ✅ SELESAI
    └── executeWorker() method di AgentRuntime
    └── Isolated context (no full history)
    └── DB tracking (execution_runs table)

Phase 2: (Evaluate dulu sebelum proceed)
    └── Full orchestrator with subtask decomposition
    └── Dependency resolution
    └── Parallel workers
```

### Apa yang Saya Ubah dari Plan Original

| Aspek        | Plan Original             | Rekomendasi Saya                                                                        |
| ------------ | ------------------------- | --------------------------------------------------------------------------------------- |
| Phase 0      | Langsung auto-route       | Split jadi 0A (recommend) + 0B (auto-route) untuk validasi classification accuracy dulu |
| Phase 1      | Langsung worker isolation | Tambah 1A (IPC abstraction) dan 1B (agent config activation) sebagai prerequisites      |
| IPC coupling | Tidak disebut             | **Harus di-address** — tanpa ini, worker tidak bisa berjalan headless                   |
| Agent config | Diasumsikan sudah aktif   | **Harus diaktifkan** — seed agents di DB saat ini dekoratif                             |
| Phase 2      | Segera setelah Phase 1    | **Evaluate Phase 1 dulu** — mungkin sudah cukup untuk most use cases                    |

---

## 📋 Catatan untuk Operational Policies (next.md)

### Dual-Perspective Review ✅ Setuju

Implementasi: inject sebagai bagian dari **worker system prompt**, bukan sebagai code logic terpisah. Worker diminta output "Speed perspective → Safety perspective → Final plan" sebelum eksekusi.

**Penting**: Ini harus **ringan** (3-5 poin per perspective, seperti plan sebutkan). Jangan sampai review overhead mengalahkan benefit model cepat.

### Tool Call Budget ✅ Setuju dengan Modifikasi

Budget policy di plan (3-6 untuk perubahan kecil, 6-12 sedang, dst.) sudah reasonable. **Tapi**: budget ini harus **soft limit dengan logging**, bukan hard block. Kalau worker terpaksa melebihi budget, log alasannya dan lanjut — jangan break execution flow.

Implementasi: extend `AgentExecutionContext` dengan `toolCallBudget` field, check di `dispatchToolCalls()`.

### Capability-Based Routing ✅ Setuju

Ini penting untuk image/vision fallback. Implementasi: tambah `capabilities` field di model config (sudah ada precedent di `opencode.json` kita dengan `modalities`).

### Fallback Chain ✅ Setuju — Tapi Phase 2+

Ini advanced feature yang butuh provider health monitoring. Untuk Phase 0-1, cukup dengan manual failover (user pilih provider lain jika satu down).

### Worker Result Contract ✅ Setuju

Format `{success, summary, changed, validation, risk, needsEscalation}` — implementasi sebagai **structured output parsing** dari worker response, bukan tool call result.

### Escalation Rule ✅ Setuju

Implementasi di Phase 1C: jika worker gagal 2x atau tool calls exceed 2x budget, auto-escalate ke model lebih kuat.

### Context Compression ✅ Setuju

Sudah ada `summarizer.ts` yang bisa di-reuse. Orchestrator compress full conversation → extract relevant context → pass ke worker.

---

## 🎯 Verdict

> [!TIP]
> **Saya setuju secara keseluruhan dengan kedua plan.** Arsitektur 2-Tier Flat dan operational policies-nya solid. Yang saya tambahkan adalah **awareness terhadap gap teknis** di codebase saat ini dan **sub-phases** yang lebih granular untuk mengurangi risiko.

**Rekomendasi start**: **Phase 0A** (Task Classification + Model Recommendation di UI). Ini paling low-risk, bisa dikerjakan dalam 1 session, dan hasilnya langsung visible ke user.

**Scope untuk session eksekusi pertama (switch ke gemini-3.5-flash)**:

1. Phase 0A — extend `classifyTaskIntent()` + UI recommendation badge
2. Phase 0B — auto-routing toggle jika waktu masih ada

---

## 🖼️ Rencana: Image Input Support pada Chat Session

### Problem Statement

Saat ini **seluruh message pipeline text-only** — dari renderer textarea, IPC bridge, agent runtime, sampai provider SDK call. Tidak ada cara bagi user untuk attach gambar ke prompt.

Padahal semua provider SDK sudah support multimodal natively:

| Provider        | SDK Support | Format                                                 |
| --------------- | ----------- | ------------------------------------------------------ |
| **Gemini**      | ✅          | `inlineData: { mimeType, data }` di `parts[]`          |
| **OpenAI**      | ✅          | `content: [{ type: 'image_url', image_url: { url } }]` |
| **OpenRouter**  | ✅          | OpenAI-compatible `content[]` array                    |
| **AgentRouter** | ✅          | OpenAI-compatible `content[]` array                    |

> [!IMPORTANT]
> Semua 5 provider yang terdaftar sudah support image di level SDK. Masalahnya hanya di **mapping function dan data flow** yang saat ini hanya melewatkan `content: string`.

---

### Current State: 8 Layer yang Harus Diubah

```
Renderer (ChatInputBar)     ← text-only textarea, no attachment UI
    ↓
Renderer Types (chat.ts)    ← Message.content: string
    ↓
IPC (ipc.d.ts)              ← prompt: string
    ↓
Preload (preload/index.ts)  ← serializes string only
    ↓
Agent IPC (agent-ipc.ts)    ← destructures prompt: string
    ↓
Agent Runtime               ← { role: 'user', content: string }
    ↓
Provider Message (types.ts) ← content: string
    ↓
Provider SDK Call            ← maps content as plain text only
```

---

### Arsitektur yang Diusulkan

#### Layer 1: Renderer — UI Components

##### shadcn/ui Components yang Bisa Dipakai

| Component        | Status           | Penggunaan                                                |
| ---------------- | ---------------- | --------------------------------------------------------- |
| **Dialog**       | ❌ Perlu install | Image preview lightbox — klik thumbnail → full-size modal |
| **Sheet**        | ✅ Sudah ada     | Alternatif side-panel gallery (opsional)                  |
| **Tooltip**      | ✅ Sudah ada     | Hover hints di attach button, filename, file size         |
| **Button**       | ✅ Sudah ada     | Paperclip/attach icon button                              |
| **ScrollArea**   | ✅ Sudah ada     | Horizontal scroll untuk multiple thumbnails               |
| **DropdownMenu** | ✅ Sudah ada     | Opsional: "Upload Image" / "Paste from Clipboard" menu    |

**Install yang dibutuhkan:**

```bash
npx shadcn@latest add dialog
```

##### Custom Components yang Harus Dibuat

| Component                  | Deskripsi                                                      | Composisi                 |
| -------------------------- | -------------------------------------------------------------- | ------------------------- |
| `ImageAttachmentStrip`     | Horizontal strip thumbnail di atas textarea                    | Custom + ScrollArea       |
| `ImageThumbnail`           | Single thumbnail dengan remove button (X) dan preview on click | Custom + Tooltip + Button |
| `ImagePreviewDialog`       | Full-size lightbox modal                                       | Dialog (shadcn)           |
| `useImageAttachments` hook | State: add, remove, validate, drag-drop, paste                 | Custom React hook         |

##### UI Layout yang Diusulkan

```
┌─────────────────────────────────────────────────────┐
│  ┌──────┐ ┌──────┐ ┌──────┐                        │  ← ImageAttachmentStrip
│  │ img1 │ │ img2 │ │ img3 │  (ScrollArea horizontal)│     (hanya muncul jika ada attachments)
│  │  ✕   │ │  ✕   │ │  ✕   │                        │
│  └──────┘ └──────┘ └──────┘                        │
├─────────────────────────────────────────────────────┤
│                                                     │
│  Textarea (existing, auto-grow)                     │  ← User tetap bisa ketik text
│  "Describe what you see in these screenshots..."    │     bersamaan dengan images
│                                                     │
├─────────────────────────────────────────────────────┤
│  📎  [Agent ▾] [Model ▾]  tokens: ~1.2K   [Send]  │  ← Meta row + attach button
└─────────────────────────────────────────────────────┘

Drag-drop overlay (muncul saat drag file ke area chat):
┌─────────────────────────────────────────────────────┐
│                                                     │
│           📷 Drop images here                       │
│           Supports PNG, JPG, GIF, WebP              │
│                                                     │
└─────────────────────────────────────────────────────┘
```

##### 3 Cara Input Image

| Method               | Implementasi                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **📎 Attach button** | Hidden `<input type="file" accept="image/*" multiple />` + Button trigger via `ref.click()`                                                                              |
| **Drag & drop**      | Native HTML5 events (`onDragEnter`, `onDragOver`, `onDrop`, `onDragLeave`) pada chat area. Tidak perlu library `react-dropzone` — di Electron, native events sudah cukup |
| **Clipboard paste**  | `onPaste` event pada textarea → `clipboardData.items` → filter `type.startsWith('image/')` → convert ke base64                                                           |

##### `useImageAttachments` Hook

```typescript
interface ImageAttachment {
  id: string // unique ID (nanoid)
  file: File // original File object
  name: string // filename
  mimeType: string // image/png, image/jpeg, etc.
  size: number // bytes
  dataUrl: string // base64 data URL for preview & sending
  thumbnailUrl: string // smaller preview (optional, bisa same as dataUrl)
}

interface UseImageAttachmentsReturn {
  attachments: ImageAttachment[]
  addFiles: (files: FileList | File[]) => Promise<void> // validate + convert to base64
  removeAttachment: (id: string) => void
  clearAll: () => void
  isDragging: boolean // drag-drop overlay state
  dragHandlers: {
    // spread ke container div
    onDragEnter: DragEventHandler
    onDragOver: DragEventHandler
    onDragLeave: DragEventHandler
    onDrop: DragEventHandler
  }
  pasteHandler: ClipboardEventHandler // spread ke textarea onPaste
  error: string | null // validation error (file too large, wrong type)
}
```

**Validation rules:**

- Max file size: **20MB per image** (Gemini limit; OpenAI 20MB; paling aman)
- Accepted types: `image/png`, `image/jpeg`, `image/gif`, `image/webp`
- Max attachments: **10 images per message** (practical limit)
- Total payload guard: warn jika total base64 > 50MB

---

#### Layer 2: Renderer Types (`types/chat.ts`)

```typescript
// Extend existing Message type
export interface ContentPart {
  type: 'text'
  text: string
} | {
  type: 'image'
  mimeType: string
  data: string        // base64 encoded
  fileName?: string
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string                     // tetap ada untuk backward compat + display
  contentParts?: ContentPart[]        // multimodal parts (jika ada images)
  attachments?: ImageAttachment[]     // untuk UI display (thumbnails)
  timestamp: Date
  // ... existing fields
}
```

> [!NOTE]
> `content: string` tetap dipertahankan untuk backward compatibility. Jika `contentParts` ada, provider harus pakai itu. Jika tidak, fallback ke `content` string.

---

#### Layer 3: IPC Signature (`ipc.d.ts` + `preload/index.ts`)

```typescript
// Opsi A (recommended): Tambah images ke options
execute: (
  agentId: string,
  prompt: string,
  model?: string,
  options?: {
    projectId?: string
    messageId?: string
    sessionId?: string
    maxSteps?: number
    images?: Array<{ mimeType: string; data: string; fileName?: string }> // NEW
  }
) => Promise<unknown>
```

**Kenapa Opsi A (images di options) bukan ubah prompt ke `string | ContentPart[]`?**

- Backward compatible — existing callers tanpa images tetap bekerja
- Lebih explicit — images adalah attachment, bukan replacement untuk text
- Preload bridge tidak perlu conditional serialization

---

#### Layer 4: Agent Runtime

**Di `agent-runtime.ts`**, saat construct user message:

```typescript
// Before (current)
messages = [...history, { role: 'user', content: prompt }]

// After
const userMessage: Message = images?.length
  ? {
      role: 'user',
      content: prompt,
      contentParts: [
        { type: 'text', text: prompt },
        ...images.map((img) => ({ type: 'image' as const, mimeType: img.mimeType, data: img.data }))
      ]
    }
  : { role: 'user', content: prompt }

messages = [...history, userMessage]
```

---

#### Layer 5: Provider Message Type (`types.ts`)

```typescript
export interface ContentPart {
  type: 'text'
  text: string
} | {
  type: 'image'
  mimeType: string
  data: string  // base64
}

export interface Message {
  role: 'user' | 'assistant' | 'tool'
  content: string
  contentParts?: ContentPart[]   // NEW — multimodal content
  toolCalls?: ToolCall[]
  toolResults?: ToolResult[]
  providerReasoning?: ProviderReasoningContinuation
}
```

---

#### Layer 6: Provider Implementations

**Gemini (`gemini-provider.ts`):**

```typescript
// Di messageToGeminiContent(), tambah handling contentParts
if (msg.contentParts) {
  parts = msg.contentParts.map((part) => {
    if (part.type === 'text') return { text: part.text }
    if (part.type === 'image')
      return {
        inlineData: { mimeType: part.mimeType, data: part.data }
      }
  })
} else {
  parts = [{ text: msg.content }]
}
```

**OpenAI / OpenRouter / AgentRouter / OpenCode:**

```typescript
// Di message mapping, tambah handling contentParts
if (msg.contentParts) {
  content = msg.contentParts.map((part) => {
    if (part.type === 'text') return { type: 'text', text: part.text }
    if (part.type === 'image')
      return {
        type: 'image_url',
        image_url: { url: `data:${part.mimeType};base64,${part.data}` }
      }
  })
} else {
  content = msg.content
}
```

---

#### Layer 7: Database Schema

```sql
-- Migration baru
ALTER TABLE conversations ADD COLUMN attachments TEXT;
-- JSON array: [{ "mimeType": "image/png", "fileName": "screenshot.png", "size": 12345, "storagePath": "attachments/abc123.png" }]
```

**Storage strategy:**

- **Jangan simpan base64 di DB** — terlalu besar, bikin DB bloated
- Simpan file ke disk: `<projectPath>/.myagent/attachments/<hash>.<ext>`
- DB hanya simpan metadata + path reference
- Saat load history, baca file dari disk dan convert ke base64 untuk kirim ke provider

---

#### Layer 8: Message Display

**Di `MessageItem.tsx`**, render image attachments untuk user messages:

```tsx
// Jika message punya attachments, render thumbnail grid
{
  msg.attachments?.length > 0 && (
    <div className="flex flex-wrap gap-2 mt-2">
      {msg.attachments.map((att) => (
        <button
          key={att.id}
          onClick={() => openPreview(att)}
          className="w-20 h-20 rounded-lg overflow-hidden border border-border hover:border-accent transition-colors"
        >
          <img src={att.dataUrl} alt={att.fileName} className="w-full h-full object-cover" />
        </button>
      ))}
    </div>
  )
}
```

---

### Execution Priority

| Priority | Task                                                   | Effort      |
| -------- | ------------------------------------------------------ | ----------- |
| **P0**   | `useImageAttachments` hook + `ImageAttachmentStrip` UI | 1 session   |
| **P0**   | IPC signature update + preload bridge                  | 0.5 session |
| **P0**   | Provider `Message` type update + 5 provider mappings   | 1 session   |
| **P1**   | DB migration + file storage + history reload           | 1 session   |
| **P1**   | `MessageItem` image display + `ImagePreviewDialog`     | 0.5 session |
| **P2**   | Drag-drop overlay animation                            | 0.5 session |
| **P2**   | Token estimation untuk images                          | 0.5 session |

**Total estimated: ~5 sessions** untuk full image support end-to-end.

---

### Image Input Testing Strategy

| Test Type                                   | Deskripsi                                                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit test — `useImageAttachments`**       | Validate file type filtering, max size enforcement, max count, add/remove/clear operations                                                |
| **Unit test — `ContentPart` serialization** | Verify base64 encoding/decoding roundtrip, JSON serialization for IPC                                                                     |
| **Integration test — provider mapping**     | Verify setiap provider convert `contentParts` ke format SDK yang benar (Gemini `inlineData` vs OpenAI `image_url`)                        |
| **Integration test — DB persistence**       | Verify attachments tersimpan ke disk, metadata ke DB, dan bisa di-reload dari history                                                     |
| **E2E test — full pipeline**                | Attach image → send → verify provider menerima image part → verify response mengacu ke image content                                      |
| **Manual QA**                               | Test semua 3 input methods: button upload, drag-drop, clipboard paste. Test dengan PNG, JPG, GIF, WebP. Test image > 20MB (harus ditolak) |

---

### Open Questions — Image Input

5. **Image token estimation**: Bagaimana menghitung token cost untuk images? Gemini dan OpenAI punya formula berbeda (Gemini: ~258 tokens per image tile, OpenAI: depends on detail level). Apakah cukup dengan rough estimate atau perlu per-provider calculation?

6. **Image di conversation history**: Saat context compression/summarization, apakah images di-drop (hanya simpan text summary) atau tetap dipertahankan? Images sangat besar di context — 1 image ≈ 258-1k tokens.

7. **Model capability check**: Jika user attach image tapi model aktif tidak support vision (misal text-only model), behavior apa yang diharapkan? Options: (a) warn + tetap kirim, (b) block send + minta ganti model, (c) auto-switch ke vision model.

------

## 🚀 Rencana Optimasi Vision Fallback & Multimodal (Belum Dikerjakan)

Kami mengidentifikasi beberapa area kritis untuk meningkatkan performa, efisiensi token, dan mencegah pembengkakan data (bloat) di database saat menggunakan vision fallback.

### Area Optimasi & Solusi

#### 1. Penyimpanan File Gambar Fisik (Mencegah Database Bloat)
* **Status**: Belum Dikerjakan
* **Masalah**: Kolom `attachments` di tabel `conversations` menyimpan data URL Base64 gambar secara utuh (bisa mencapai 2.7MB per gambar). Ini membuat database SQLite membengkak dengan cepat dan memperlambat pemuatan riwayat pesan.
* **Solusi**: Simpan file gambar fisik ke disk lokal di folder data aplikasi (misal `~/.myagent/attachments/`) dan simpan path referensi filenya saja di database SQLite. Konversikan kembali ke Base64 saat runtime membutuhkan pengiriman payload ke API.

#### 2. Caching Deskripsi Gambar (Image Description Cache)
* **Status**: Belum Dikerjakan
* **Masalah**: Gambar yang sama (misalnya screenshot UI yang sama selama debugging) sering dikirim berkali-kali di sesi yang berbeda, memaksa model vision fallback mendeskripsikannya ulang dari nol yang memakan waktu 12+ detik.
* **Solusi**: Hitung hash gambar (MD5/SHA-256). Simpan hasil deskripsi visual di tabel baru `image_description_cache`. Jika hash yang sama terdeteksi, ambil deskripsi dari cache instan tanpa memanggil API fallback.

#### 3. Resizing & Kompresi Otomatis di Renderer
* **Status**: Belum Dikerjakan
* **Masalah**: Screenshot mentah beresolusi tinggi langsung dikirim ke API, menghabiskan banyak bandwidth dan token serta meningkatkan risiko kegagalan upload.
* **Solusi**: Lakukan resizing gambar otomatis di Renderer (HTML Canvas API) dengan membatasi dimensi terpanjang ke max `1024px` atau `1280px` sebelum dikirim ke main process.

#### 4. Adaptive & Aggressive Timeout
* **Status**: Belum Dikerjakan
* **Masalah**: Timeout statis 30 detik membuat pengguna harus menunggu terlalu lama jika model fallback pertama hang sebelum beralih ke model fallback kedua.
* **Solusi**: Gunakan timeout awal yang lebih agresif (misal 15 detik) untuk model pertama. Jika gagal merespons, potong request (`abort`) dan segera beralih ke model fallback berikutnya.

#### 5. Token Pruning pada Workspace Memory
* **Status**: Belum Dikerjakan
* **Masalah**: Deskripsi visual yang terlalu panjang dapat memakan terlalu banyak kuota token input model utama.
* **Solusi**: Tambahkan pemangkasan karakter/token deskripsi jika melebihi batas tertentu sebelum digabungkan ke prompt akhir.

---

## Open Questions

1. **Fast model default**: Model mana yang jadi default `fast` tier? `gemini-3-flash`? `deepseek-v4-flash`? Atau configurable per-provider?

2. **Phase 0 scope**: Apakah Phase 0 hanya untuk agent yang sedang aktif (executor), atau juga untuk planner dan reviewer?

3. **Auto-routing granularity**: Apakah auto-route per-prompt (setiap prompt di-classify ulang), atau per-session (sekali classify, model tetap selama session)?

4. **Cost visibility**: Apakah perlu tampilin estimated cost per model tier di UI sebelum user confirm?

---

## Testing Strategy

> [!IMPORTANT]
> Setiap phase **harus punya test yang jalan sebelum merge**. Tanpa ini, regresi akan sulit dilacak saat layer orchestration bertambah.

### Phase 0A: Unit Test + Snapshot Test

**Target**: `classifyTaskIntent()` dan `resolveSearchReadQuota()` di [search-read-quota.ts](file:///Users/ibnu/Documents/ngoding/personal/MyAgent/src/main/agent/search-read-quota.ts)

| Test Type                                    | Deskripsi                                                                                                                                                                                             | Contoh                                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **Unit test — classification accuracy**      | Verify setiap `TaskType` ter-classify dengan benar dari prompt patterns                                                                                                                               | `"buatkan file auth.ts"` → `targeted_edit`, `"kenapa error ini?"` → `debugging`               |
| **Unit test — edge cases**                   | Prompt ambigu, prompt campuran, prompt kosong, prompt sangat panjang                                                                                                                                  | `"review lalu refactor auth module"` → priority ke `large_refactor` atau `codebase_analysis`? |
| **Unit test — model tier mapping**           | Verify `TaskType` → model tier (`fast`/`standard`/`powerful`) mapping sesuai config                                                                                                                   | `simple_question` → `fast`, `large_refactor` → `powerful`                                     |
| **Snapshot test — classification stability** | Kumpulkan 20-30 real prompts dari conversation history, simpan expected classification sebagai snapshot. Jika classification berubah, test fail — developer harus review apakah perubahan intentional | File: `__tests__/fixtures/classification-snapshots.json`                                      |

```typescript
// Contoh test structure
describe('classifyTaskIntent', () => {
  it.each([
    ['buatkan file auth.ts dengan interface User', 'targeted_edit'],
    ['kenapa error TypeError di line 42?', 'debugging'],
    ['jelaskan arsitektur project ini', 'codebase_analysis'],
    ['refactor semua provider ke pattern baru', 'large_refactor'],
    ['apa itu TypeScript?', 'simple_question']
  ])('classifies "%s" as %s', (prompt, expected) => {
    expect(classifyTaskIntent(prompt).taskType).toBe(expected)
  })
})
```

---

### Phase 0B: Integration Test — Auto-routing

**Target**: `AgentRuntime.execute()` model selection logic

| Test Type                                | Deskripsi                                                                         |
| ---------------------------------------- | --------------------------------------------------------------------------------- |
| **Integration test — auto-route active** | Ketika toggle aktif, verify model yang dipilih runtime sesuai classification tier |
| **Integration test — user override**     | Ketika user explicitly pilih model, auto-route harus di-bypass                    |
| **Integration test — fallback**          | Jika fast model tidak available/configured, fallback ke default model tanpa error |
| **Manual QA**                            | Verify recommendation badge di UI tampil dengan tier yang benar                   |

---

### Phase 1A: Golden Test — IPC Abstraction Refactor

> [!WARNING]
> Phase 1A adalah **pure refactor** (extract `event.sender.send()` ke EventEmitter). Behavior harus **100% identical** sebelum dan sesudah. Golden test memastikan ini.

**Approach**: Record actual IPC event sequence dari satu full agent execution sebelum refactor, lalu replay dan verify sequence identik setelah refactor.

| Test Type                           | Deskripsi                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Golden test — event sequence**    | Capture semua `event.sender.send()` calls (event name + payload shape) selama satu agent run. Setelah refactor, run yang sama harus produce event sequence identik |
| **Golden test — tool call results** | Verify tool dispatch results tidak berubah — same input → same output                                                                                              |
| **Regression guard**                | Jalankan existing test suite (jika ada) + manual smoke test: send prompt → verify streaming, tool calls, final response semua masih bekerja                        |

```typescript
// Contoh golden test concept
describe('IPC Abstraction — No Behavior Change', () => {
  it('produces identical event sequence after refactor', async () => {
    const events: Array<{ channel: string; args: unknown[] }> = []
    const mockEmitter = createMockEmitter((channel, ...args) => {
      events.push({ channel, args: args.map(stripTimestamps) })
    })

    await agentRuntime.execute(mockEmitter, testPrompt, testConfig)

    expect(events).toMatchSnapshot() // golden snapshot
  })
})
```

---

### Phase 1B: Integration Test — Agent Config Activation

**Target**: Runtime benar-benar baca `agents.tools` dan `agents.system_prompt` dari DB

| Test Type                                     | Deskripsi                                                                                                                                     |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Integration test — tool filtering**         | Buat agent di DB dengan `tools: ["readFile", "listFiles"]`. Verify `AgentRuntime` hanya expose 2 tools tersebut ke LLM, bukan semua 15+ tools |
| **Integration test — custom system prompt**   | Buat agent dengan custom `system_prompt`. Verify `buildSystemPrompt()` menggunakan prompt tersebut (atau merge dengan base template)          |
| **Integration test — permission inheritance** | Verify agent dengan `safety_mode: 'autonomous'` tidak trigger permission modal untuk write tools                                              |
| **Negative test — invalid tool name**         | Agent config punya tool name yang tidak exist di registry → graceful fallback, tidak crash                                                    |

```typescript
describe('Agent Config Activation', () => {
  it('filters tools based on agent.tools column', async () => {
    // Setup: create agent with limited tools
    db.prepare(`UPDATE agents SET tools = ? WHERE id = ?`).run(
      JSON.stringify(['readFile', 'listFiles']),
      'test-agent'
    )

    const tools = await agentRuntime.resolveToolsForAgent('test-agent')

    expect(tools.map((t) => t.name)).toEqual(['readFile', 'listFiles'])
    expect(tools.map((t) => t.name)).not.toContain('createFile')
  })
})
```

---

### Phase 1C: E2E Test — Orchestrator → Worker → Result Pipeline

**Target**: Full pipeline dari orchestrator spawn worker sampai result collection

| Test Type                        | Deskripsi                                                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **E2E test — happy path**        | Orchestrator receive task → classify → spawn File Worker → worker execute tool → return structured result → orchestrator synthesize |
| **E2E test — worker failure**    | Worker encounter error → return `{success: false, needsEscalation: true}` → orchestrator escalate ke model kuat                     |
| **E2E test — worker timeout**    | Worker exceed `maxSteps` → return partial result → orchestrator handle gracefully                                                   |
| **E2E test — tool call budget**  | Worker exceed budget soft limit → log warning → continue (not crash)                                                                |
| **E2E test — context isolation** | Verify worker context TIDAK contain full parent conversation history                                                                |
| **Mock worker approach**         | Untuk test pipeline tanpa actual LLM call, gunakan mock worker yang return predefined structured results                            |

```typescript
describe('Orchestrator-Worker Pipeline', () => {
  it('delegates file task to worker and collects result', async () => {
    const mockWorker = createMockWorker({
      response: {
        success: true,
        summary: 'Created auth-types.ts',
        changed: ['src/types/auth-types.ts'],
        validation: 'TypeScript compile OK',
        risk: 'none',
        needsEscalation: false
      }
    })

    const result = await orchestrator.executeWithWorker({
      task: 'buat auth-types.ts dengan interface User',
      workerType: 'file',
      worker: mockWorker
    })

    expect(result.success).toBe(true)
    expect(result.summary).toContain('auth-types.ts')
  })

  it('escalates when worker fails twice', async () => {
    const failingWorker = createMockWorker({
      response: { success: false, needsEscalation: true }
    })
    const escalationSpy = vi.spyOn(orchestrator, 'escalateToStrongerModel')

    await orchestrator.executeWithWorker({
      task: 'complex refactor',
      workerType: 'file',
      worker: failingWorker
    })

    expect(escalationSpy).toHaveBeenCalled()
  })
})
```

---

### Testing Infrastructure Notes

> [!NOTE]
> Project saat ini menggunakan **Vitest** (via `electron-vite`). Test files harus di `src/**/__tests__/` atau `src/**/*.test.ts`.

**Test runner commands**:

```bash
# Unit tests
npx vitest run src/main/agent/__tests__/search-read-quota.test.ts

# All agent tests
npx vitest run src/main/agent/

# Watch mode during development
npx vitest src/main/agent/
```

**Mock strategy**:

- Database: gunakan in-memory SQLite (`better-sqlite3` dengan `:memory:`)
- LLM providers: mock `provider.generate()` return predefined `GenerateResult`
- IPC events: mock `event.sender.send()` dan capture calls
- File system: mock via `memfs` atau scoped temp directory

---

## Verification Plan (Manual QA)

Selain automated tests di atas, setiap phase juga perlu **manual verification**:

### Phase 0A/0B Manual QA

- Verify recommendation badge muncul di UI untuk berbagai task types
- Verify auto-routing: simple prompt → fast model, complex prompt → standard/powerful
- Verify user override: manual model selection bypass auto-route
- Verify response quality: fast model masih deliver acceptable results

### Phase 1A Manual QA

- Smoke test: send prompt → verify streaming, tool calls, final response semua masih bekerja identik
- Verify no UI regressions dari IPC abstraction

### Phase 1B/1C Manual QA

- Verify worker execution visible di tool call log UI
- Verify `execution_runs` table populated correctly
- Performance benchmark: compare latency/cost antara single-agent vs orchestrated execution
- Error handling: trigger worker failure → verify escalation notification
