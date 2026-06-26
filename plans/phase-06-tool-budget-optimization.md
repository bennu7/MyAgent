# PHASE-06: Tool Budget Optimization & Workflow Control

> **Status:** Planned  
> **Priority:** High  
> **Dependencies:** Phase 3A (redundancy control), Phase 3B (tool memory), Phase 3C (result efficiency), Tool Governor Stage 1  
> **Target:** Mengatasi kekhawatiran tool call limit (50) dan thinking mode constraint dengan optimization berbasis architecture yang solid

---

## 1. Executive Summary

Phase ini fokus pada **optimization layer** di atas fondasi Phase 3 yang sudah ada. Bukan rebuild, tapi **refine & extend** Tool Governor untuk handle:

- **Workflow bloat prevention** (task sederhana melebar jadi 20+ tool calls)
- **Chunked reasoning** (stop infinite loop thinking)
- **State snapshot persistence** (avoid re-read & duplicate analysis)
- **Smart result compression** (kurangi token overhead)
- **Real-time budget visibility** (dashboard monitoring)

**Core Philosophy:**

> Tool limit bukan masalah jumlah, tapi masalah **control & compression**.

---

## 2. Problem Statement

### Current State

✅ Tool Governor Stage 1 implemented (tracking, observability)  
✅ Basic redundancy control (duplicate, quota, write budget)  
✅ Tool memory & policy guards  
✅ Issue-01 resolved (bounded analysis)

### Gap

❌ Governor masih **pasif** — baru block setelah tool dipanggil  
❌ Belum ada **workflow intention detection** di awal  
❌ Model masih bisa melebar dari scope prompt  
❌ Result besar (file 500+ baris) belum di-compact  
❌ Sequential tool calls padahal bisa parallel  
❌ User tidak punya **visibility** real-time budget

### Impact

- Task sederhana ("analisa 2 file") bisa jadi 15-20 tool calls
- Context window penuh karena result tidak di-compact
- Tool budget 50 habis sebelum task selesai
- Model loop: read → patch → verify (verify tidak perlu)

---

## 3. Architecture Enhancement

### 3.1 Tool Governor Stage 2 — Active Workflow Synthesis

**Upgrade dari Stage 1 (passive tracking) ke Stage 2 (active control).**

#### Components

```typescript
interface WorkflowBudget {
  // Chunked reasoning limit
  maxPlanningSteps: 5
  maxExecutionSteps: 10
  maxToolsPerStep: 8

  // State snapshot
  snapshot: {
    filesRead: Set<string>
    filesModified: Set<string>
    decisionsCache: Map<string, any>
    toolUsage: ToolBudgetTracker
    lastIntent: string
  }

  // Scope boundary
  allowedScopes: string[] // e.g., ["src/main/agent", "plans/phase-06"]
  intentDrift: boolean // true if model keluar dari scope
}
```

#### Workflow Phases

```mermaid
stateDiagram-v2
    [*] --> Analysis
    Analysis --> Planning: intent clear
    Analysis --> Clarification: intent unclear
    Clarification --> Planning
    Planning --> Execution: budget OK
    Planning --> StopEarly: budget low
    Execution --> Summary
    Summary --> [*]

    note right of Planning: Max 5 steps
    note right of Execution: Max 10 tools
```

#### Key Features

1. **Intention Detection**
   - Parse user prompt untuk extract scope & target files
   - Inject ke system prompt: "Focus only on: [scope]"
   - Block tool calls yang keluar scope (dengan override permission)

2. **Early Stopping**
   - Jika tool usage >70% dan task belum selesai → suggest split task
   - Jika 3+ sequential calls tanpa progress → interrupt

3. **Chunked Reasoning Enforcement**
   ```
   Phase 1: Analyze (max 3 tool calls untuk understand problem)
   Phase 2: Plan (max 5 steps, no tool execution)
   Phase 3: Execute (max N tools based on remaining budget)
   Phase 4: Summarize (0 tool calls, compose result)
   ```

---

### 3.2 Smart Result Compaction

**Goal:** Kurangi token overhead dari tool result yang besar.

#### Strategy

| Tool         | Original Size | Compacted  | Method                                      |
| ------------ | ------------- | ---------- | ------------------------------------------- |
| `readFile`   | 500 lines     | 50 lines   | Show only relevant sections + summary       |
| `searchCode` | 50 matches    | 10 matches | Priority-aware: show high-signal first      |
| `grepFile`   | 30 results    | 10 results | Group by file, show context for top matches |
| `gitDiff`    | 2000 lines    | 200 lines  | Show changed hunks only, skip unchanged     |

#### Implementation

```typescript
interface CompactionRule {
  tool: string
  threshold: number // apply if result > threshold tokens
  strategy: 'summarize' | 'trim' | 'highlight'
  keepLines: number
  metadata: {
    originalSize: number
    compactedSize: number
    savings: number
  }
}
```

#### Example

**Before:**

```
readFile result: 800 lines of code (12,000 tokens)
```

**After:**

```
[Compacted Result]
Lines 1-50: imports and setup
...
Lines 245-260: function calculateBudget() {
  // relevant section
}
...
Lines 780-800: exports

[Metadata]
Original: 800 lines (12,000 tokens)
Shown: 80 lines (1,200 tokens)
Savings: 90%
Full content cached. Use readFileLines(path, 245, 260) to expand.
```

---

### 3.3 Parallel Tool Batching Auto-Detection

**Problem:** Model sering sequential padahal bisa parallel.

#### Detection Pattern

```typescript
// Pattern yang terdeteksi
const patterns = [
  {
    name: 'sequential_reads',
    detect: ['readFile(A)', 'readFile(B)', 'readFile(C)'],
    suggest: 'Batch: readFile([A, B, C])'
  },
  {
    name: 'search_then_read',
    detect: ['searchCode()', 'readFile(match1)', 'readFile(match2)'],
    suggest: 'Batch reads after search'
  },
  {
    name: 'multi_patch',
    detect: ['patchFile(A)', 'patchFile(B)', 'patchFile(C)'],
    suggest: 'Group patches by file'
  }
]
```

#### Runtime Behavior

```
Turn 1: Model calls readFile(A)
Turn 2: Model calls readFile(B)

→ Governor detects pattern
→ Suggest: "Detected sequential reads. Next time batch: readFile([A,B,C])"
→ Track pattern untuk learning
```

---

### 3.4 State Snapshot Persistence

**Goal:** Avoid re-read & duplicate analysis across messages.

#### Snapshot Schema

```typescript
interface StateSnapshot {
  conversationId: string
  lastUpdated: number

  // File state
  files: {
    [path: string]: {
      readAt: number
      contentHash: string
      summary: string // AI-generated 2-line summary
      keyFunctions: string[] // extracted function names
    }
  }

  // Decisions cache
  decisions: {
    [question: string]: {
      answer: any
      confidence: number
      validUntil: number
    }
  }

  // Tool usage tracking
  toolUsage: {
    total: number
    byTool: Record<string, number>
    byFile: Record<string, number>
  }
}
```

#### Lifecycle

```mermaid
sequenceDiagram
    participant User
    participant Agent
    participant Snapshot
    participant Tools

    User->>Agent: "Analisa file X"
    Agent->>Snapshot: Check if X already read
    alt Not in snapshot
        Agent->>Tools: readFile(X)
        Tools-->>Agent: content
        Agent->>Snapshot: Save X + summary
    else In snapshot
        Snapshot-->>Agent: Return cached summary
        Note over Agent: Skip readFile, use cache
    end
    Agent-->>User: Result
```

#### Injection to System Prompt

```
[State Snapshot]
Already analyzed in this conversation:
- src/main/agent/core.ts (read at msg #3)
  Summary: Core agent orchestrator, handles tool routing and budget tracking.
  Key functions: execute(), planWorkflow(), trackBudget()

- plans/phase-06-*.md (read at msg #5)
  Summary: Tool budget optimization plan.

Use this knowledge to avoid re-reading. Only re-read if user explicitly asks or if file might have changed.
```

---

### 3.5 Budget Dashboard UI

**Goal:** Real-time visibility untuk user & model.

#### UI Components

```
┌─────────────────────────────────────────┐
│ 🔧 Tool Budget                          │
├─────────────────────────────────────────┤
│ Total: ████████████░░░░░░░░ 35/50 (70%) │
│ Reads: ███████░░░░░░░░░░░░░ 12/20 (60%) │
│ Writes: ██░░░░ 1/2 (50%)                │
│                                          │
│ ⚠️ Warning: >70% budget used            │
│ Suggestion: Complete task in next 10    │
│             calls or split into phases  │
└─────────────────────────────────────────┘
```

#### Injection to Model Context

Saat budget >70%, inject ke system prompt:

```
[⚠️ BUDGET ALERT]
Tool calls: 35/50 used (70%)
Reads: 12/20 used
Writes: 1/2 used

Prioritize:
1. Use cached information from state snapshot
2. Batch remaining tool calls
3. Focus only on completing current task
4. Avoid verification reads (trust patchFile result)
```

---

## 4. Implementation Roadmap

### Week 1: Foundation

- [ ] Create `WorkflowBudget` interface
- [ ] Implement intention detection parser
- [ ] Add scope boundary enforcement to Governor
- [ ] Write unit tests

### Week 2: Core Features

- [ ] Implement chunked reasoning phases
- [ ] Add early stopping logic
- [ ] Build result compaction engine
- [ ] Integrate with existing Tool Governor

### Week 3: State & Memory

- [ ] Design `StateSnapshot` schema
- [ ] Implement snapshot persistence (SQLite)
- [ ] Add snapshot injection to system prompt
- [ ] Test cross-message memory

### Week 4: UI & Monitoring

- [ ] Build budget dashboard UI component
- [ ] Add real-time budget tracking
- [ ] Implement alert system (>70% warning)
- [ ] Add budget visualization to chat

### Week 5: Optimization

- [ ] Parallel batching auto-detection
- [ ] Pattern learning from tool usage
- [ ] Performance tuning
- [ ] Integration tests

### Week 6: Polish

- [ ] Documentation update
- [ ] Architecture.md creation
- [ ] User guide for budget management
- [ ] Metrics & analytics dashboard

---

## 5. Success Metrics

### Quantitative

| Metric                        | Current | Target | Method                     |
| ----------------------------- | ------- | ------ | -------------------------- |
| Avg tools per simple task     | 15-20   | 5-8    | Track via Governor metrics |
| Token overhead from results   | ~40%    | <15%   | Result compaction ratio    |
| Sequential calls (batchable)  | ~60%    | <20%   | Pattern detection          |
| Re-read same file in conv     | ~30%    | <5%    | Snapshot cache hit rate    |
| Task completion within budget | ~70%    | >95%   | Success rate tracking      |

### Qualitative

- [ ] User reports fewer "budget exceeded" warnings
- [ ] Model stays in scope for focused tasks
- [ ] Dashboard provides actionable insights
- [ ] Snapshot reduces redundant analysis

---

## 6. Risk & Mitigation

### Risk 1: Over-restriction

**Problem:** Governor terlalu strict, block tool calls yang sebenarnya valid.

**Mitigation:**

- Implement override permission system
- Log all blocks untuk review
- Tune threshold berdasarkan feedback

### Risk 2: Snapshot Staleness

**Problem:** Cached file summary outdated setelah file modified.

**Mitigation:**

- Invalidate snapshot entry saat `patchFile`/`editFile` called
- Add timestamp + content hash check
- Manual cache clear command

### Risk 3: Compaction Loss

**Problem:** Compact result kehilangan informasi penting.

**Mitigation:**

- Always keep full result in cache
- Provide `expandResult(id)` command
- Smart highlight menggunakan prompt context

### Risk 4: UI Overhead

**Problem:** Budget dashboard menambah kompleksitas UI.

**Mitigation:**

- Toggle on/off via settings
- Collapse by default, expand on click
- Minimal design, tidak ganggu chat flow

---

## 7. Integration Points

### 7.1 Tool Governor Extension

```typescript
// Existing (Stage 1)
class ToolGovernor {
  evaluate(call: ToolCall): Decision
  track(result: ToolResult): void
}

// New (Stage 2)
class ToolGovernor {
  // Existing methods
  evaluate(call: ToolCall): Decision
  track(result: ToolResult): void

  // New methods
  detectIntent(prompt: string): WorkflowIntent
  enforceScope(call: ToolCall, intent: WorkflowIntent): Decision
  checkBudget(phase: 'analyze' | 'plan' | 'execute'): BudgetStatus
  compactResult(result: ToolResult): CompactedResult
  getSnapshot(conversationId: string): StateSnapshot
  updateSnapshot(snapshot: Partial<StateSnapshot>): void
  suggestBatch(calls: ToolCall[]): BatchSuggestion | null
}
```

### 7.2 System Prompt Injection

```typescript
function buildSystemPrompt(context: {
  budget: BudgetStatus
  snapshot: StateSnapshot
  intent: WorkflowIntent
}): string {
  return `
${basePrompt}

[Workflow Scope]
Task: ${context.intent.task}
Focus: ${context.intent.scope.join(', ')}
Max steps: ${context.intent.maxSteps}

[Budget Status]
${context.budget.warning ? '⚠️ ' : ''}Tool calls: ${context.budget.used}/${context.budget.total}

[Known State]
${formatSnapshot(context.snapshot)}

[Instructions]
- Stay within scope: ${context.intent.scope}
- Prioritize cached information
- Batch tool calls when possible
- Stop at step ${context.intent.maxSteps}
  `
}
```

### 7.3 UI Components

```tsx
// Budget widget
<ToolBudgetWidget
  total={50}
  used={35}
  breakdown={{ reads: 12, writes: 1, search: 8, git: 4 }}
  onExpand={() => showDetailedMetrics()}
/>

// Snapshot viewer
<StateSnapshotViewer
  snapshot={currentSnapshot}
  onInvalidate={(path) => clearCache(path)}
/>

// Governor metrics
<GovernorMetrics
  blocked={5}
  suggested={3}
  patterns={['sequential_reads', 'verify_after_patch']}
/>
```

---

## 8. Testing Strategy

### Unit Tests

- Intention detection parser
- Scope boundary enforcement
- Result compaction accuracy
- Snapshot persistence & retrieval
- Budget calculation

### Integration Tests

- Full workflow: analyze → plan → execute → summarize
- Cross-message snapshot persistence
- Governor + compaction + snapshot working together
- UI updates reflect backend state

### E2E Tests

- Simple task (5-8 tools) within budget
- Complex task properly chunked across phases
- Budget warning triggers at 70%
- Snapshot prevents duplicate reads

---

## 9. Documentation Updates

### Files to Create/Update

1. **ARCHITECTURE.md** (new)
   - Core layers diagram
   - Tool Governor architecture
   - State management flow
   - Tool routing rules

2. **PRD.md** (update)
   - Add Phase 6 to roadmap
   - Update current stage status
   - Reference architecture doc

3. **README.md** (update)
   - Add budget management section
   - Link to architecture doc

4. **Tool Router Rules** (new doc)
   ```markdown
   | Tool       | Cost | Max/File | Max/Step | Cache? |
   | ---------- | ---- | -------- | -------- | ------ |
   | grepFile   | 0.5  | ∞        | 5        | yes    |
   | readFile   | 1.0  | 1        | 3        | yes    |
   | patchFile  | 2.0  | 2        | 2        | no     |
   | searchCode | 1.0  | 1        | 1        | yes    |
   ```

---

## 10. Future Enhancements (Post-Phase 6)

### 10.1 Sub-Agent Delegation

- Split large task ke multiple sub-agents dengan budget terpisah
- Each sub-agent: isolated context, 50 tool limit
- Orchestrator mengumpulkan hasil

### 10.2 Model-Specific Tool Exposure

- Model besar (GPT-5.5): full toolset
- Model kecil (Gemini Flash): subset tools untuk reduce confusion

### 10.3 Predictive Budget Allocation

- Machine learning untuk predict tool usage berdasarkan prompt
- Auto-suggest: "This task might need ~25 tools, split into 2 phases?"

### 10.4 Tool Call Replay & Optimization

- Record successful workflow patterns
- Suggest optimized tool sequence untuk similar future tasks

---

## 11. References

- **Issue-01:** Bounded file analysis tool budget (resolved)
- **Phase 3A:** Basic tool call redundancy control
- **Phase 3B:** Tool memory & policy guards
- **Phase 3C:** Token efficiency & result compaction
- **Phase 4:** Tool call orchestration
- **Tool Governor Stage 1:** Foundation & observability

---

## 12. Approval & Sign-off

- [ ] Architecture reviewed
- [ ] Implementation plan approved
- [ ] Resource allocation confirmed
- [ ] Timeline agreed
- [ ] Success metrics defined

**Next Action:** Create ARCHITECTURE.md + start Week 1 implementation

---

**Document Version:** 1.0  
**Last Updated:** 2026-06-26  
**Author:** bennu7 😎  
**Status:** Ready for Implementation
