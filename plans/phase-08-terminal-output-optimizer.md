# Phase 08 — Terminal Output Optimizer (RTK-Inspired)

> **Status:** 🔲 Proposal  
> **Priority:** Medium (after Phase 07 MCP Hub vertical slices stabilize)  
> **Parent / related:** [phase-3c-a-compact-tool-result.md](./phase-3c-a-compact-tool-result.md), [phase-3c-token-efficiency-kv-cache.md](./phase-3c-token-efficiency-kv-cache.md), [phase-3d-git-verification-governor.md](./phase-3d-git-verification-governor.md)  
> **Prior art (external):** [rtk-ai/rtk](https://github.com/rtk-ai/rtk) — CLI proxy that filters command stdout before LLM context  
> **Proposed by:** product discussion (token efficiency + `terminal_exec`)  
> **Date:** 2026-07-12

---

## 1. Executive Summary

MyAgent already caps `terminal_exec` results aggressively (`TERMINAL_MAX_OUTPUT_CHARS = 600` via Phase 3C-A). That saves **volume**, but uses **blind head-truncate**, which often drops the most important lines (test failures, `error TS…` at the end of logs).

[RTK](https://github.com/rtk-ai/rtk) documents ~70–90% token savings on shell-heavy sessions by **semantically** filtering CLI output (failures-only tests, compact git, grouped lint, etc.). Those numbers are **not** a 1:1 promise for MyAgent’s full context bill — many README operations are already routed to **native tools** (`searchCode`, `grepFile`, `git*`) via the terminal command translator.

**This phase ports RTK ideas into MyAgent’s model channel**, not the RTK binary as a product dependency:

| This phase IS                                           | This phase is NOT                                |
| ------------------------------------------------------- | ------------------------------------------------ |
| Signal-preserving compression for `terminal_exec` → LLM | Bundling / requiring `rtk` on user machines      |
| Command-family profiles (test, tsc, lint, …)            | Replacing native git/fs tools with shell+rtk     |
| Model-payload only (PTY UI stays full)                  | Filtering the user-visible terminal the same way |
| Internal filters first; optional external RTK later     | Marketing claim “−80% all MyAgent tokens”        |

**Success metric (honest):** better _effective_ tokens per successful fix (fewer blind retries), with controlled char budgets — not “shorter than 600 at all costs”.

---

## 2. Motivation & Evidence

### 2.1 External benchmark (RTK README — prior art only)

Illustrative 30‑minute Claude Code shell session (medium TS/Rust project):

| Operation             | Standard  | rtk      | Savings   |
| --------------------- | --------- | -------- | --------- |
| ls / tree             | 2,000     | 400      | −80%      |
| cat / read            | 40,000    | 12,000   | −70%      |
| grep / rg             | 16,000    | 3,200    | −80%      |
| git status/diff/log   | …         | …        | −75–80%   |
| cargo/npm test        | 25,000    | 2,500    | −90%      |
| **Total (CLI dumps)** | **~118k** | **~24k** | **~−80%** |

Footnote from RTK: estimates vary by project size. These figures measure **CLI dump tokens**, not full chat context (system + tools + history).

### 2.2 MyAgent reality check

| Layer                     | Behavior today                                   | Gap                                                               |
| ------------------------- | ------------------------------------------------ | ----------------------------------------------------------------- |
| **Native tools**          | `searchCode`, `grepFile`, `readFile*`, `git*`    | Prefer these; translator already steals many shell cmds           |
| **Translator**            | `git …`, `cat/grep/rg/find/ls`, … → native tools | README rows for ls/cat/rg/git often **never hit** `terminal_exec` |
| **3C-A terminal compact** | Head-truncate to **600** chars                   | Volume OK; **failures at log end lost**                           |
| **PTY buffer**            | Up to 5MB for long commands                      | UI can show full; model should not                                |
| **Message budget**        | Old tool results pruned further                  | Does not fix bad _current_ terminal signal                        |

**Realistic impact of this phase on total session tokens:**

| Agent style                                 | Expected total-session impact                     |
| ------------------------------------------- | ------------------------------------------------- |
| Mostly native tools                         | ~0–10%                                            |
| Mix + occasional test/build shell           | ~5–20%                                            |
| Heavy `npm test` / `tsc` / custom pipelines | ~15–35% of **tool-result** tokens (not full bill) |

Do **not** put “−80% MyAgent tokens” in acceptance criteria.

### 2.3 Why still worth building

1. **Quality bug:** head-truncate systematically destroys failure tails.
2. **Remaining shell surface:** test runners, typecheck, lint, docker, custom scripts — still common and noisy.
3. **Aligns with 3C philosophy:** deterministic, no extra LLM call, raw retained for audit.
4. **Optional advanced path:** power users with RTK installed can later plug external filters without changing architecture.

---

## 3. Problem Statement

### Current path

```text
terminal_exec
  → PTY capture (clean ANSI, secrets mask)
  → full-ish result object { command, output, exitCode, … }
  → compactToolResult('terminal_exec')  // blind head 600 chars
  → messages / next model turn
```

### Broken cases

1. `vitest` / `npm test` — failures and stack traces at **end** → truncated away.
2. `tsc` — many errors; model sees only banner/start.
3. `eslint` — noisy stylish output; need rule/file grouping, not first 600 chars of spinner.
4. Generic long installs — head is progress spam; useful bit is exit + last errors.
5. Interactive/REPL — must **never** aggressive-filter (control flow depends on full prompt state).

### Root causes

- Compactor is **length-only**, not **intent-aware**.
- No command **family classification**.
- No separation of **display channel** (UI) vs **model channel** (already partial, but compact is too dumb).
- No metrics to prove ROI before expanding filters.

---

## 4. Goals & Non-Goals

### Goals

1. **Signal-preserving** terminal results for the LLM under a bounded char budget.
2. **Command-family profiles** for high-value shell ops (test, tsc, lint first).
3. **Upgrade 3C-A** `compactTerminalExec` from head-truncate to structured summary when possible.
4. **Model channel only** — do not rewrite what the user sees in the terminal panel.
5. **Zero hard dependency** on external `rtk` binary for default path.
6. **Observability** — chars in/out, filter name, hit/miss (dev/telemetry).
7. Design-ready hook for optional **external RTK** backend (advanced setting, later).

### Non-Goals

- Marketplace or auto-install of RTK.
- Replacing Phase 3C compactors for `searchCode` / `readFile` / etc.
- Teaching the agent to prefer shell over native tools.
- Full RTK command surface (100+ CLIs) in v1.
- Filtering stdin/interactive password flows.
- Claiming RTK README −80% as product SLA.

---

## 5. Design Principles

1. **RTK-inspired, not RTK-embedded** — borrow filter _patterns_; implement in TypeScript under MyAgent control.
2. **Deterministic** — no LLM summarization for this layer (same as 3C-A).
3. **Fail open** — unknown command family → improved generic strategy (head+tail+error harvest), never drop exitCode/session metadata.
4. **Preserve structure for governors** — keep `command`, `exitCode`, `sessionId`, `timedOut`, `waitingForManualInput`, etc.
5. **Prefer native tools** — optimizer must not encourage shell for git/fs; translator remains source of truth for redirects.
6. **Raw retained** — full cleaned output stays in raw result store / DB audit paths as today.
7. **Slightly higher budget OK if signal is better** — e.g. 600 → 1500–2500 for failure blocks is a win if retries drop.

---

## 6. Target Architecture

```text
terminal_exec handler
  → rawResult (cleaned output, metadata)     // UI / audit can use full
  → [NEW] terminalOutputOptimizer.apply({
        command, output, exitCode, settings
     })
        → classifyCommandFamily(command)
        → profile.filter(output) | genericStrategy
        → OptimizedTerminalPayload
  → compactToolResult('terminal_exec', …)    // may become thinner / pass-through
  → tool message to model
```

### 6.1 Module layout (proposed)

```text
src/main/agent/terminal-optimize/   # or src/main/tools/terminal/optimize/
  types.ts                 # CommandFamily, OptimizeResult, settings
  classify-command.ts      # family detection (allowlist heuristics)
  strategies/
    generic-head-tail.ts   # head + tail + error-line harvest
    test-runner.ts         # vitest/jest/pytest/cargo test/go test…
    tsc.ts
    eslint.ts
    docker.ts              # later
    index.ts
  apply-optimizer.ts       # orchestration
  metrics.ts               # chars before/after, family, filter id
  __tests__/
```

Wire point options (pick one in implementation PR):

- **A (preferred):** run optimizer **inside** `compactTerminalExec` / pre-step in `compactToolResult` for `terminal_exec` only.
- **B:** run in `tool-dispatch` after execute, before compact.
- **C:** run at end of `handleTerminalExec` only for the object destined to the model (must not shrink UI payload if shared).

**Critical:** UI event payloads and on-disk session logs should remain **full** (or separately capped). Only the **LLM tool result** is optimized.

### 6.2 Optimized payload shape (model-facing)

```ts
interface OptimizedTerminalResult {
  command: string
  exitCode: number | null
  sessionId?: string
  timedOut?: boolean
  waitingForManualInput?: boolean
  // …other existing metadata fields preserved

  /** Short human summary for the model */
  summary: string

  /** Filter that ran (for debugging / telemetry) */
  outputFilter: 'none' | 'generic' | 'test' | 'tsc' | 'eslint' | 'docker' | 'external_rtk'

  /** Primary text blob under budget (failures, errors, tail) */
  output: string

  /** Optional structured hints */
  failures?: string[]
  errorCount?: number
  stats?: Record<string, number | string>

  compacted?: boolean
  note?: string
}
```

### 6.3 Command classification (v1 allowlist)

| Family        | Match heuristics (examples)                                                 | Profile goal                    |
| ------------- | --------------------------------------------------------------------------- | ------------------------------- |
| `test`        | `vitest`, `jest`, `pytest`, `npm test`, `bun test`, `cargo test`, `go test` | failures + counts + short stack |
| `tsc`         | `tsc`, `vue-tsc`, `bun run typecheck` (heuristic)                           | file:line errors grouped        |
| `eslint`      | `eslint`, `bun run lint`                                                    | rule + file grouping            |
| `docker`      | `docker ps`, `docker compose`                                               | table compact (later)           |
| `generic`     | everything else non-interactive                                             | head+N + tail+M + error lines   |
| `passthrough` | interactive markers, tiny output, manual-input wait                         | no aggressive filter            |

Refuse aggressive filtering when:

- `waitingForManualInput === true`
- REPL/DB CLI prompt state requires full output
- output length already under small threshold (e.g. &lt; 800 chars)
- user setting = `off`

---

## 7. Settings UX

```text
Settings → Agent / Terminal (or Token efficiency)

Terminal output optimizer (model channel only):
  ( ) Off           — keep current 3C head-truncate only
  (•) Smart         — internal profiles (DEFAULT)
  ( ) External RTK  — use `rtk` if installed & trusted; else Smart
```

| Mode           | Behavior                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `off`          | Today’s compact only (document behavior)                                                                                 |
| `smart`        | Internal classifiers + profiles                                                                                          |
| `external_rtk` | If `rtk` on PATH and version OK → allowlisted rewrite **or** pipe filter; else fallback Smart + once-per-session warning |

**v1 ships `off` + `smart` only.** `external_rtk` is a designed extension (Phase 08.4), not MVP.

Optional tool arg (later):

```ts
terminal_exec({ command: 'npm test', outputMode: 'full' | 'smart' | 'failures_only' })
```

Agent-visible override for rare “need full log” cases; default follows settings.

---

## 8. Implementation Plan

### Phase 08.0 — Baseline & metrics (spike, 0.5–1 day)

- Log (dev / optional setting): per `terminal_exec` — command family guess, raw output chars, compact chars, exitCode.
- Sample real sessions or fixtures: top command families by frequency.
- Decide budget defaults (e.g. generic 1200, test 2000, tsc 2000).
- **Exit criteria:** written note in this plan or ISSUES with top-5 families; no user-facing feature required.

### Phase 08.1 — Generic signal-preserving truncate (MVP core)

Replace pure head-truncate with:

1. Keep first `H` lines/chars (command echo context).
2. Keep last `T` lines/chars (where failures usually are).
3. Harvest lines matching error heuristics (`error`, `Error:`, `FAIL`, `✗`, `TS[0-9]+`, `panic:`, etc.) up to `E` lines.
4. Dedupe and assemble under max budget.
5. Always preserve metadata fields.

**Acceptance:**

- [ ] Fixture: long log with failure only in last 20% → failure text present in model payload.
- [ ] Fixture: short output → unchanged.
- [ ] Interactive / manual-input results → not mangled.
- [ ] Existing compact tests updated; no regression on non-terminal compactors.
- [ ] UI terminal still shows full (or existing) buffer.

### Phase 08.2 — High-value profiles: test + tsc + eslint

- `test-runner.ts`: detect fail blocks, summary counts (`N passed`, `M failed`).
- `tsc.ts`: group `path(line,col): error TS…`.
- `eslint.ts`: group by rule or file; drop stylish chrome.
- Unit tests with recorded fixtures (no network).

**Acceptance:**

- [ ] Vitest-like fixture: all failed test names visible under budget.
- [ ] tsc fixture: ≥95% of error lines retained or summarized with file paths.
- [ ] Unknown test CLI falls back to generic strategy safely.

### Phase 08.3 — Expand families + settings UI

- docker / package-manager install noise (optional).
- Settings toggle Off / Smart.
- Persist setting via `app_settings`.
- System prompt one-liner: terminal results may be optimized; re-run with care / use native tools for code.

**Acceptance:**

- [ ] User can disable optimizer.
- [ ] Default Smart for new installs.
- [ ] Telemetry counters available in debug log.

### Phase 08.4 — Optional External RTK (advanced, later)

Only if 08.0–08.2 metrics show shell still dominates **and** power users request it:

- Detect `rtk` binary + semver allowlist.
- Allowlist command families only (never blind wrap everything).
- Model channel only; fail open to Smart.
- Document security: PATH trust, no auto-download.

**Acceptance:**

- [ ] Without rtk installed, behavior ≡ Smart.
- [ ] With rtk, allowlisted commands produce filtered payload; metrics label `external_rtk`.
- [ ] No crash if rtk fails mid-command.

---

## 9. Relationship to Existing Systems

| System                            | Interaction                                                 |
| --------------------------------- | ----------------------------------------------------------- |
| **3C-A compact-tool-result**      | Extend/replace `compactTerminalExec`; keep registry pattern |
| **raw-result-store**              | Store pre-optimize or post-clean full output for audit      |
| **terminal-command-translator**   | Unchanged; still prefer native git/fs                       |
| **terminal-output-parser**        | Keep ANSI clean / prompt detect; optimizer runs after clean |
| **message-budget / auto-compact** | Orthogonal; still apply on history                          |
| **Governor / search-read quota**  | Unchanged; fewer confused retries is a side benefit         |
| **Phase 07 MCP**                  | Orthogonal; do not block on MCP                             |

---

## 10. Risks & Mitigations

| Risk                                         | Mitigation                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------- |
| Over-filter hides the one line that mattered | Fail open; budgets with head+tail; fixtures; setting Off                    |
| Double compression (profile + 600 head)      | Single pipeline; profile output already budgeted; compact may pass-through  |
| Classification false positives               | Allowlist-first; generic fallback                                           |
| Agent prefers shell because “smart output”   | Prompt + translator: native tools first; optimizer is not a feature to seek |
| External RTK supply chain                    | Optional, version pin, never default                                        |
| Users think UI is filtered                   | Explicit copy: “model channel only”                                         |
| Inflated product claims                      | AC uses fixtures + quality, not README −80%                                 |

---

## 11. Testing Plan

### Unit

- Classifier: command → family matrix.
- Generic head/tail/error harvest.
- Each profile with golden fixtures (before/after snapshots).
- Passthrough rules (short, interactive, off).

### Integration

- `handleTerminalExec` or dispatch path: full output in raw store; optimized in tool message.
- Regression: Phase 3C-A tests for other tools green.

### Manual

- Run failing vitest via agent; confirm model sees failure names.
- Run `tsc` with errors; model cites file:line.
- Toggle Off; confirm older truncate behavior.
- Confirm terminal panel still scrollable full log.

---

## 12. Telemetry / Debug (lightweight)

Emit structured log (debug level):

```ts
{
  event: 'terminal_output_optimized',
  family: 'test',
  filter: 'test',
  charsIn: 48000,
  charsOut: 1800,
  exitCode: 1,
  mode: 'smart'
}
```

Optional later: surface aggregate in Token Usage settings (not MVP).

---

## 13. File / Area Touch List

```text
src/main/agent/compaction/compact-tool-result.ts   # terminal path
src/main/agent/compaction/compact-types.ts         # budgets, types
src/main/agent/compaction/__tests__/*
src/main/tools/terminal/terminal-exec-handler.ts   # only if split UI vs model payload
src/main/agent/execution/tool-dispatch.ts          # optional wire
src/main/agent/terminal-optimize/*                 # new
src/main/ipc/settings-ipc.ts                       # setting get/set
src/renderer/.../TerminalSettings.tsx or Token*    # Off/Smart UI
packages/shared/src/types/ipc.d.ts                 # if setting exposed
plans/phase-08-terminal-output-optimizer.md        # this file
```

---

## 14. Suggested PR Breakdown

| PR  | Scope                                                       |
| --- | ----------------------------------------------------------- |
| PR1 | 08.1 generic head+tail+errors + tests                       |
| PR2 | 08.2 test + tsc profiles + fixtures                         |
| PR3 | eslint profile + settings Off/Smart UI                      |
| PR4 | metrics polish; optional external_rtk prototype behind flag |

---

## 15. Open Questions

| #   | Question                                       | Proposal                                         |
| --- | ---------------------------------------------- | ------------------------------------------------ |
| 1   | Default budget per family?                     | generic 1200, test/tsc 2000, hard cap 4000       |
| 2   | Optimize in compact layer vs handler?          | Prefer compact/dispatch model-channel only (A/B) |
| 3   | Should `bun run test` always classify as test? | Yes if first tokens match known runners          |
| 4   | Ship external RTK in same major phase?         | No — 08.4 only after Smart proves value          |
| 5   | Expose optimizer stats in Token dashboard?     | Defer; debug logs first                          |
| 6   | Conflict with AgentRouter tool result caps?    | Run optimizer first; AR trim still applies       |

---

## 16. Decision Log

| Decision                  | Choice                      | Rationale                                         |
| ------------------------- | --------------------------- | ------------------------------------------------- |
| Product name              | Terminal Output Optimizer   | Avoid implying rtk binary dependency              |
| Default mode              | Smart (internal)            | Zero install friction                             |
| RTK binary                | Optional advanced later     | Portability + security                            |
| UI filtering              | No                          | User trust / debugging                            |
| Primary ROI               | Signal quality under budget | Not raw “shorter always”                          |
| Promise −80% total tokens | **Rejected** as AC          | Different architecture than Claude shell sessions |
| Sequence vs Phase 07      | After MCP hub P0–P2 stable  | Avoid parallel risk on agent runtime              |

---

## 17. Acceptance Criteria (Phase 08 complete = through 08.3)

- [ ] Generic strategy preserves end-of-log failures in fixtures.
- [ ] Test + tsc (+ eslint) profiles covered by unit fixtures.
- [ ] Settings: Off / Smart; default Smart.
- [ ] Model payloads optimized; terminal UI not stripped to match.
- [ ] No hard dependency on `rtk`.
- [ ] Existing non-terminal compaction tests pass.
- [ ] Docs in this plan updated with any budget constants chosen at implement time.
- [ ] Explicit non-claim: RTK README savings are prior art, not product SLA.

---

## 18. References

- RTK project: https://github.com/rtk-ai/rtk — CLI output filtering for LLM context
- MyAgent: `TERMINAL_MAX_OUTPUT_CHARS = 600` in `src/main/agent/compaction/compact-types.ts`
- MyAgent: `compactTerminalExec` in `src/main/agent/compaction/compact-tool-result.ts`
- MyAgent: `terminal-command-translator.ts` — native redirects for git/fs shell commands
- Phase 3C-A plan: deterministic per-tool compaction (DONE)

---

## 19. One-Line Summary

> **Upgrade `terminal_exec` model payloads from blind 600-char head truncation to RTK-inspired, signal-preserving, family-aware filters — internal by default, no required rtk install, no −80% total-token fantasy SLA.**
