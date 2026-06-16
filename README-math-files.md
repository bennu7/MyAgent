# Math & Test Files in src

## src/utils/mathHelper.ts

This file provides an iterative implementation of the Fibonacci sequence. It exports a single function `fibonacci(n: number): number` which computes the n-th Fibonacci number. The implementation uses iteration rather than recursion for efficiency. It includes input validation: the function strictly accepts non-negative integers — passing a negative number or a non-integer (e.g., `1.5`) throws an `Error`. `fib(0)` returns `0`, `fib(1)` returns `1`, and so forth.

## src/utils/**tests**/mathHelper.test.ts

A unit test suite written with **Vitest** (`describe`, `it`, `expect`) for the `fibonacci` function. It contains 8 test cases covering: base cases (`fib(0)`, `fib(1)`), small values (`fib(2)`, `fib(5)`), larger values (`fib(10)`, `fib(20)`), and error handling for negative input and non-integer input (float values like `1.5` and `3.14`).

## src/main/agent/**tests**/agent-runtime-autoroute.test.ts

Tests auto-routing logic for model execution. Verifies that the execution model is overridden when auto-route is enabled, resolving the appropriate model via `resolveExecutionModel()` from `agent-runtime.ts`.

## src/main/agent/**tests**/agent-runtime-config.test.ts

Tests configuration loading for the agent runtime — covers initialization of `AgentRuntime`, loading agent row configuration from the database, and setting up system prompts and tools.

## src/main/agent/**tests**/agent-runtime-fallback.test.ts

Tests model fallback behaviour: when the primary host fails, the runtime should automatically fall back to a backup model. Validates `HostHealthTracker` integration and the fallback logic within the agent runtime.

## src/main/agent/**tests**/agent-runtime-golden.test.ts

Tests the "golden path" (happy path) of the agent runtime — a full successful `AgentRuntime.run()` lifecycle from start to completion.

## src/main/agent/**tests**/agent-runtime-messages.test.ts

Tests message budgeting logic — specifically `trimMessagesToBudget()` and `pruneOlderToolResults()` from the `message-budget.ts` module. Verifies that long message histories are correctly trimmed and older tool results are pruned to stay within a configured token budget.

## src/main/agent/**tests**/agent-runtime-worker.test.ts

Tests worker execution mode of the agent runtime — covers inserting, updating, and tracking execution runs in the database when running as a worker.

## src/main/agent/**tests**/host-health-tracker.test.ts

Tests the `HostHealthTracker` class (from `host-health-tracker.ts`). Validates the core health-tracking methods: `recordCall()` for recording API call outcomes, `isHostHealthy()` for checking current host status, and `reset()` for clearing health records.

## src/main/agent/**tests**/model-capabilities.test.ts

Tests model capability detection — verifies `isModelVisionCapable()` for determining if a model supports vision/image inputs, and `resolveModelTypeFromCapabilities()` for mapping capability flags to a model type classification.

## src/main/agent/**tests**/orchestrator-coordinator.test.ts

Tests the `OrchestratorCoordinator` class — covers task complexity detection (`isTaskComplex()`), subtask parsing (`parseSubtasks()`), and full orchestrator-driven task execution for decomposing complex user requests into manageable subtasks.

## src/main/agent/**tests**/search-read-quota.test.ts

Tests quota management for search and read operations. Verifies `classifyTaskIntent()` for determining the nature of a task, `resolveSearchReadQuota()` for computing the allowed number of search/read calls, and `stableStringify()` for deterministic JSON serialization used in cache key generation.

## src/main/agent/**tests**/vision-fallback-chain.test.ts

Tests vision fallback logic — when the primary vision-capable model times out or fails, the system should fall back through a chain of alternative vision models until one succeeds, ensuring multimodal requests are still fulfilled.
