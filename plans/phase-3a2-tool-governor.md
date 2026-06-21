# Tool Governor Roadmap

Tool Governor is the runtime boundary that unifies PLAN-3B memory and guards,
PLAN-3C result efficiency, and PLAN-4 orchestration. It is not a separate
planner and does not replace permission or tool execution.

## Stage 1 — Foundation And Observability

**Status:** Implemented

- Route stable Phase 3A policies through `ToolGovernor.evaluate()`.
- Keep permission checks and real execution inside the dispatcher.
- Track visible, requested, executed, skipped, failed, and completed calls.
- Track raw/context result bytes and estimated token savings.
- Track run-level progress events and consecutive calls without progress.
- Persist structured metric snapshots in the existing agent log.
- Keep replacement and workflow-level synthesis decisions passive; use `defer`
  only for the bounded action-task reflection gate.

### Stage 1 Hardening

- Migrate legacy agent capability names to current registered tools.
- Validate write capability before action-oriented runs begin.
- Reserve action-task budget with one reflection after six reads and a hard
  pre-write read ceiling of eight.
- Treat a successful full-file read as coverage for all later ranges.
- Sanitize forced synthesis output and report incomplete work honestly when no
  write succeeded.

## Stage 2 — Run-Local Read Memory And Result Cache

- Store raw results internally and return compact summaries with result refs.
- Return cached results for exact duplicates and contained read ranges.
- Invalidate file facts and read cache after successful writes.
- Measure cache hit rate and real token savings before cross-session caching.

## Stage 3 — Deterministic Tool Visibility

- Select a minimal tool profile from task type and current workflow state.
- Preserve safe fallback tools when classification confidence is low.
- Expose terminal, web, MCP, and vision tools only when relevant and enabled.
- Do not add embedding or model-based tool discovery in this stage.

## Stage 4 — Reflection And Light Orchestration

- Trigger one reflection after three calls without progress or high budget use.
- Add passive recommendations for `defer`, `replace`, and `force_synthesis`.
- Enable enforcement only after false-positive metrics are acceptable.
- Evolve toward `discover -> inspect -> apply -> synthesize`.

## Success Metrics

- Task completion does not regress.
- Median tool calls, input tokens, and latency decrease.
- False skips remain observable and low.
- Duplicate reads and searches decrease.
- Progress is reached earlier in the run.
