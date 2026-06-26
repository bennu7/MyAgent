# PLAN-6A: Tool Call Continuation & Resume

> **Status:** 🔲 Proposal  
> **Priority:** HIGH  
> **Dependencies:** Phase 3A (Tool Governor Stage 1), Phase 6 (Budget Optimization)  
> **Proposed by:** bennu7 😎  
> **Date:** 2026-06-26

---

## 1. Executive Summary

Saat ini, jika eksekusi tool calls gagal di tengah jalan (timeout, error, user interrupt), model akan mengulang dari awal saat user meminta "lanjutkan". Ini pemborosan tool budget, token, dan waktu.

**Phase 6A** menambahkan **Tool Call Continuation System** yang menyimpan state eksekusi partial dan memungkinkan model melanjutkan dari tool call terakhir yang berhasil.

### Key Benefits:

- 🎯 **Save tool budget** — Tool yang sudah sukses tidak dipanggil ulang
- 💰 **Save tokens** — Result yang sudah ada tidak dikirim ulang ke model
- ⚡ **Faster recovery** — Langsung lanjut dari posisi gagal
- 😌 **Better UX** — User tinggal klik "Continue" atau bilang "lanjutin"

---

## 2. Problem Statement

### Current Behavior (Broken):

```
┌─ Turn 1 ─────────────────────────┐
│ Model request 15 tool calls:     │
│ ✅ [1-10] success                 │
│ ❌ [11] stuck/timeout             │
│ ⏸️  [12-15] not executed          │
└───────────────────────────────────┘
         ↓
┌─ Turn 2: User says "lanjutin" ───┐
│ 🔄 Model starts from scratch     │
│ 💸 Tool [1-10] called AGAIN       │
│ ❌ Wasted budget + tokens         │
└───────────────────────────────────┘
```

### Root Causes:

1. **No execution state persistence** — Tool results hilang setelah error
2. **No partial result injection** — Model tidak tahu tool mana yang sudah sukses
3. **No continuation signal** — Runtime tidak deteksi "continue intent" dari user

---

## 3. Proposed Solution

### 3.1 Architecture Overview

```mermaid
graph TB
    A[User: 'lanjutin'] --> B{Detect Continue Intent}
    B -->|Yes| C[Load Execution Checkpoint]
    B -->|No| D[Normal Flow]

    C --> E[Inject Partial Results]
    E --> F[Resume from Failed Tool]
    F --> G[Execute Remaining Tools]

    D --> H[Fresh Execution]

    style C fill:#ffd93d
    style E fill:#ffd93d
    style F fill:#6bcf7f
```

### 3.2 Core Components

#### A. **Execution Checkpoint Manager**

Menyimpan state eksekusi saat terjadi interruption:

```typescript
interface ToolExecutionCheckpoint {
  messageId: string
  timestamp: number

  // Tool calls state
  requestedCalls: ToolCall[] // Semua tool yang diminta model
  executedCalls: ExecutedTool[] // Tool yang sudah berhasil
  failedCall?: {
    // Tool yang gagal
    index: number
    toolCall: ToolCall
    error: string
    timestamp: number
  }
  pendingCalls: ToolCall[] // Tool yang belum dieksekusi

  // Context
  conversationSnapshot: {
    lastUserMessage: string
    assistantText: string
    modelUsed: string
  }

  // Metadata
  budgetUsed: {
    toolCalls: number
    tokens: number
  }
  canResume: boolean
}

interface ExecutedTool {
  id: string
  name: string
  args: Record<string, unknown>
  result: unknown
  executedAt: number
  tokensUsed?: number
}
```

#### B. **Continue Intent Detector**

Deteksi apakah user message adalah "continue request":

```typescript
class ContinueIntentDetector {
  static detect(userMessage: string): boolean {
    const patterns = [
      /^(lanjut|lanjutin|continue|resume|next)/i,
      /^(coba lagi|try again|retry)/i,
      /^(terusin|teruskan|proceed)/i,
      /just continue/i,
      /keep going/i
    ]

    return patterns.some((pattern) => pattern.test(userMessage.trim()))
  }

  static shouldUseCheckpoint(userMessage: string, hasCheckpoint: boolean): boolean {
    return hasCheckpoint && this.detect(userMessage)
  }
}
```

#### C. **Partial Result Injector**

Inject hasil tool yang sudah sukses ke context model:

```typescript
class PartialResultInjector {
  inject(checkpoint: ToolExecutionCheckpoint, messages: Message[]): Message[] {
    const resumeContext: Message = {
      role: 'assistant',
      content: this.buildResumeMessage(checkpoint)
    }

    const toolResults: Message[] = checkpoint.executedCalls.map((tool) => ({
      role: 'tool',
      tool_call_id: tool.id,
      name: tool.name,
      content: JSON.stringify(tool.result)
    }))

    // Inject setelah user message terakhir
    return [
      ...messages.slice(0, -1),
      resumeContext,
      ...toolResults,
      messages[messages.length - 1] // user "continue" message
    ]
  }

  private buildResumeMessage(checkpoint: ToolExecutionCheckpoint): string {
    const { executedCalls, failedCall, pendingCalls } = checkpoint

    return `[System: Resuming from previous execution]
✅ Completed: ${executedCalls.length} tools
${failedCall ? `❌ Failed at: ${failedCall.toolCall.name} (${failedCall.error})` : ''}
⏸️  Pending: ${pendingCalls.length} tools

Continue from where you left off.`
  }
}
```

#### D. **Checkpoint Storage**

Persist checkpoint ke disk untuk survive app restart:

```typescript
class CheckpointStorage {
  private checkpointsDir = path.join(app.getPath('userData'), 'checkpoints')

  async save(checkpoint: ToolExecutionCheckpoint): Promise<void> {
    const filePath = path.join(this.checkpointsDir, `${checkpoint.messageId}.json`)
    await fs.writeFile(filePath, JSON.stringify(checkpoint, null, 2))
  }

  async load(messageId: string): Promise<ToolExecutionCheckpoint | null> {
    const filePath = path.join(this.checkpointsDir, `${messageId}.json`)

    if (!(await fs.pathExists(filePath))) return null

    const data = await fs.readFile(filePath, 'utf-8')
    return JSON.parse(data)
  }

  async getLatest(): Promise<ToolExecutionCheckpoint | null> {
    const files = await fs.readdir(this.checkpointsDir)
    if (files.length === 0) return null

    // Sort by timestamp, get latest
    const latest = files
      .map((f) => path.join(this.checkpointsDir, f))
      .sort((a, b) => {
        const statA = fs.statSync(a)
        const statB = fs.statSync(b)
        return statB.mtimeMs - statA.mtimeMs
      })[0]

    const data = await fs.readFile(latest, 'utf-8')
    return JSON.parse(data)
  }

  async cleanup(olderThanHours = 24): Promise<void> {
    const files = await fs.readdir(this.checkpointsDir)
    const now = Date.now()
    const cutoff = now - olderThanHours * 60 * 60 * 1000

    for (const file of files) {
      const filePath = path.join(this.checkpointsDir, file)
      const stat = await fs.stat(filePath)

      if (stat.mtimeMs < cutoff) {
        await fs.remove(filePath)
      }
    }
  }
}
```

---

## 4. Integration Flow

### 4.1 Execution Phase (Create Checkpoint)

```typescript
// Di step-executor.ts
async function executeSingleAgentStep(params: StepParams): Promise<StepResult> {
  const { response, tools } = params

  const checkpoint: ToolExecutionCheckpoint = {
    messageId: generateId(),
    timestamp: Date.now(),
    requestedCalls: response.toolCalls || [],
    executedCalls: [],
    pendingCalls: response.toolCalls || [],
    conversationSnapshot: {
      lastUserMessage: getLastUserMessage(),
      assistantText: response.text,
      modelUsed: response.modelId
    },
    budgetUsed: { toolCalls: 0, tokens: 0 },
    canResume: true
  }

  try {
    for (const [index, toolCall] of checkpoint.requestedCalls.entries()) {
      const result = await executeToolCall(toolCall, tools)

      checkpoint.executedCalls.push({
        id: toolCall.id,
        name: toolCall.name,
        args: toolCall.args,
        result,
        executedAt: Date.now()
      })

      checkpoint.pendingCalls.shift()
      checkpoint.budgetUsed.toolCalls++
    }
  } catch (error) {
    // Save checkpoint on failure
    checkpoint.failedCall = {
      index: checkpoint.executedCalls.length,
      toolCall: checkpoint.pendingCalls[0],
      error: error.message,
      timestamp: Date.now()
    }

    await checkpointStorage.save(checkpoint)
    throw error
  }

  return { toolResults: checkpoint.executedCalls }
}
```

### 4.2 Resume Phase (Load & Continue)

```typescript
// Di agent-coordinator.ts
async function handleUserMessage(message: string): Promise<void> {
  const latestCheckpoint = await checkpointStorage.getLatest()

  if (ContinueIntentDetector.shouldUseCheckpoint(message, !!latestCheckpoint)) {
    // Resume mode
    const messages = await buildMessageHistory()
    const injectedMessages = partialResultInjector.inject(latestCheckpoint, messages)

    // Update budget: kurangi yang sudah terpakai
    const remainingBudget = {
      toolCalls: MAX_TOOL_CALLS - latestCheckpoint.budgetUsed.toolCalls,
      tokens: MAX_TOKENS - latestCheckpoint.budgetUsed.tokens
    }

    // Kirim ke model dengan context partial results
    const response = await callModel(injectedMessages, remainingBudget)

    // Execute only remaining tools
    await executeRemainingTools(response, latestCheckpoint)

    // Clear checkpoint on success
    await checkpointStorage.cleanup(0)
  } else {
    // Normal flow
    await executeNormalFlow(message)
  }
}
```

---

## 5. UI/UX Enhancements

### 5.1 Visual Indicator

Tampilkan checkpoint state di chat:

```typescript
// Component: CheckpointIndicator.tsx
interface CheckpointIndicatorProps {
  checkpoint: ToolExecutionCheckpoint
  onContinue: () => void
  onDiscard: () => void
}

export function CheckpointIndicator({ checkpoint, onContinue, onDiscard }: CheckpointIndicatorProps) {
  return (
    <div className="checkpoint-banner">
      <div className="checkpoint-icon">⏸️</div>
      <div className="checkpoint-content">
        <h4>Execution Paused</h4>
        <p>
          ✅ {checkpoint.executedCalls.length} tools completed
          {checkpoint.failedCall && ` · ❌ Failed: ${checkpoint.failedCall.toolCall.name}`}
          · ⏸️ {checkpoint.pendingCalls.length} pending
        </p>
        <div className="checkpoint-actions">
          <button onClick={onContinue}>▶️ Continue</button>
          <button onClick={onDiscard} className="secondary">🗑️ Discard</button>
        </div>
      </div>
    </div>
  )
}
```

### 5.2 Auto-Suggest

Ketika ada checkpoint, tampilkan suggestion chip:

```typescript
// Di InputArea.tsx
{hasCheckpoint && (
  <div className="suggestion-chips">
    <button onClick={() => sendMessage('lanjutin')}>
      ▶️ Continue from checkpoint
    </button>
    <button onClick={() => sendMessage('mulai dari awal')}>
      🔄 Start fresh
    </button>
  </div>
)}
```

---

## 6. Implementation Roadmap

### **Week 1: Core Infrastructure**

- [ ] Create `CheckpointStorage` class
- [ ] Create `ToolExecutionCheckpoint` interface
- [ ] Implement checkpoint save on tool execution failure
- [ ] Write unit tests for storage

### **Week 2: Intent Detection & Injection**

- [ ] Implement `ContinueIntentDetector`
- [ ] Implement `PartialResultInjector`
- [ ] Integrate checkpoint loading into message flow
- [ ] Test with mock checkpoints

### **Week 3: Execution Integration**

- [ ] Modify `step-executor.ts` to create checkpoints
- [ ] Modify `agent-coordinator.ts` to detect & resume
- [ ] Update budget tracking to subtract executed tools
- [ ] E2E test: normal execution → failure → resume

### **Week 4: UI & Polish**

- [ ] Build `CheckpointIndicator` component
- [ ] Add suggestion chips to input area
- [ ] Implement "Discard checkpoint" action
- [ ] Auto-cleanup old checkpoints (>24h)

---

## 7. Success Metrics

| Metric                       | Target | Current | Measurement                          |
| ---------------------------- | ------ | ------- | ------------------------------------ |
| **Tool call waste on retry** | <10%   | ~80%    | Track duplicate calls after failure  |
| **Token saved per resume**   | >50%   | 0%      | Compare fresh vs resume payload      |
| **Time to recovery**         | <5s    | ~30s    | Measure user click → execution start |
| **Checkpoint success rate**  | >95%   | N/A     | % of successful resumes              |

---

## 8. Edge Cases & Considerations

### 8.1 Stale Checkpoints

**Problem:** File sudah berubah sejak checkpoint dibuat  
**Solution:** Validate file timestamps; warn user if mismatch

### 8.2 Model Switch

**Problem:** User switch dari GPT-5 ke Gemini saat resume  
**Solution:** Allow cross-model resume; store tool results as portable JSON

### 8.3 Multiple Checkpoints

**Problem:** User memiliki >1 paused execution  
**Solution:** Show list of checkpoints; let user choose which to resume

### 8.4 Checkpoint Expiry

**Problem:** Checkpoint terlalu lama (>24h)  
**Solution:** Auto-cleanup + notify user "checkpoint expired"

---

## 9. Testing Strategy

### Unit Tests:

```typescript
describe('CheckpointStorage', () => {
  it('should save checkpoint to disk')
  it('should load latest checkpoint')
  it('should cleanup old checkpoints')
})

describe('ContinueIntentDetector', () => {
  it('should detect "lanjutin"')
  it('should detect "continue"')
  it('should reject unrelated messages')
})

describe('PartialResultInjector', () => {
  it('should inject executed tools into messages')
  it('should preserve message order')
  it('should build resume context message')
})
```

### Integration Tests:

```typescript
describe('Tool Call Continuation E2E', () => {
  it('should create checkpoint on tool failure')
  it('should resume from checkpoint when user says "lanjutin"')
  it('should NOT resume when user sends different message')
  it('should update budget correctly on resume')
})
```

---

## 10. Documentation Updates

Files yang perlu dibuat/update:

- [ ] `docs/features/tool-continuation.md` — User-facing documentation
- [ ] `ARCHITECTURE.md` — Add Checkpoint Manager to system diagram
- [ ] `PRD.md` — Update Phase 6 roadmap
- [ ] `CHANGELOG.md` — Add Phase 6A entry

---

## 11. Future Enhancements (Post-Phase 6A)

### 11.1 Smart Checkpoint Suggestions

Model bisa decide sendiri kapan harus pause:

```
"I've analyzed 10 files. This might take a while.
Should I continue or would you like to review first?"
```

### 11.2 Checkpoint Branching

User bisa create multiple branches dari satu checkpoint:

```
Checkpoint A
├─ Branch 1: Continue with original plan
└─ Branch 2: Try alternative approach
```

### 11.3 Collaborative Checkpoints

Share checkpoint dengan user lain (team mode)

---

## 12. Risk & Mitigation

| Risk                     | Impact | Likelihood | Mitigation                   |
| ------------------------ | ------ | ---------- | ---------------------------- |
| **Disk space growth**    | Medium | High       | Auto-cleanup after 24h       |
| **Corrupted checkpoint** | Low    | Low        | Validate JSON schema on load |
| **User confusion**       | Medium | Medium     | Clear UI indicators + docs   |
| **Performance overhead** | Low    | Low        | Async save; cleanup on idle  |

---

## 13. References

- **Phase 3A:** Basic Tool Call Redundancy Control
- **Phase 6:** Tool Budget Optimization
- **Issue-01:** Bounded File Analysis Tool Budget

---

## 14. Approval & Sign-off

- [ ] **Architect Review** — Struktur checkpoint design approved
- [ ] **Security Review** — Checkpoint storage location & cleanup logic verified
- [ ] **UX Review** — Checkpoint indicator & suggestion chips mockup approved
- [ ] **Implementation Ready** — All dependencies (Phase 3A, Phase 6) completed

---

**Proposed by:** bennu7 😎  
**Status:** Ready for implementation after Phase 6 completion
