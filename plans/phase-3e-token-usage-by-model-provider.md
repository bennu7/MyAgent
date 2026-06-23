# Phase 3E — Token Usage Breakdown by Model & Provider

## Context

Phase 3 token usage dashboard (v1) tracks usage by project and session but has no visibility into which AI model or provider consumed the most tokens. This matters because users run multiple models (Gemini Flash, GPT-4o, DeepSeek, etc.) and providers (Gemini, OpenRouter, AgentRouter) and need to understand their per-model footprint.

The `conversations` table already stores `input_tokens` / `output_tokens` per assistant message, but does not record which model or provider generated that message. `AgentExecutionContext` carries both `selectedModel` and `providerId` at runtime but they are never written to the DB row.

## Goal

Add `model_id` and `provider_id` to every saved assistant message, then surface a "By Model" and "By Provider" breakdown inside the existing Token Usage settings tab — no new table, no new page.

## Implementation Plan

### 1. DB Migration (`src/main/db.ts`)

Add migration `024_add_model_provider_to_conversations`:

```sql
ALTER TABLE conversations ADD COLUMN model_id TEXT;
ALTER TABLE conversations ADD COLUMN provider_id TEXT;
CREATE INDEX IF NOT EXISTS idx_conversations_model ON conversations(model_id);
CREATE INDEX IF NOT EXISTS idx_conversations_provider ON conversations(provider_id);
```

Historical rows get `NULL` for both columns — existing queries use `COALESCE` so no breakage.

### 2. Conversation Service (`src/main/services/conversation-service.ts`)

- Add `modelId?: string` and `providerId?: string` to `SaveMessageInput`
- Extend the `INSERT` SQL in `saveMessage()` to write those columns
- Extend `SaveAssistantRunInput` (inherits from `SaveMessageInput`) — no extra field needed

### 3. Response Handler (`src/main/agent/llm/response-handler.ts`)

In `saveAssistantRunAndEmitEnd()`, pass `context.selectedModel` as `modelId` and `context.providerId` as `providerId` to `conversationService.saveAssistantRun()`.

### 4. Token Usage Service (`src/main/services/token-usage-service.ts`)

Add two new query methods:

- `getModelBreakdown(filters)` — GROUP BY `model_id`, returns `ModelTokenUsage[]`
- `getProviderBreakdown(filters)` — GROUP BY `provider_id`, returns `ProviderTokenUsage[]`

Both skip rows where `model_id IS NULL` to avoid a giant `(unknown)` bucket from historical data.

### 5. IPC Handler (`src/main/ipc/token-usage-ipc.ts`)

Add two handlers:

- `token-usage:by-model`
- `token-usage:by-provider`

### 6. Preload & Types

- `src/preload/index.ts` — expose `getByModel` and `getByProvider` under `window.api.tokenUsage`
- `packages/shared/src/types/ipc.d.ts` — add the two method signatures to `tokenUsage`

### 7. Frontend (`src/renderer/src/components/settings/TokenUsageSettings.tsx`)

Extend the existing breakdown tabs from 2 → 4:

```
By Project | By Session | By Model | By Provider
```

Both new tabs render a simple table (name, messages, tokens) same pattern as existing tabs. No new chart — the existing daily line chart already shows overall trend.

## Files to Modify

| File                                                          | Change                                    |
| ------------------------------------------------------------- | ----------------------------------------- |
| `src/main/db.ts`                                              | Migration 024                             |
| `src/main/services/conversation-service.ts`                   | `modelId`, `providerId` fields + INSERT   |
| `src/main/agent/llm/response-handler.ts`                      | Pass model/provider to `saveAssistantRun` |
| `src/main/services/token-usage-service.ts`                    | 2 new query methods                       |
| `src/main/ipc/token-usage-ipc.ts`                             | 2 new handlers                            |
| `src/preload/index.ts`                                        | 2 new IPC bridges                         |
| `packages/shared/src/types/ipc.d.ts`                          | 2 new type signatures                     |
| `src/renderer/src/components/settings/TokenUsageSettings.tsx` | 2 new tabs                                |

## Verification

1. `bun run typecheck` — no errors
2. `bun run build` — clean build
3. Run app, start a chat with any model → open Settings → Token Usage → "By Model" tab shows the model name with token count
4. Switch model mid-session → send another message → model breakdown shows both models
5. Historical messages (NULL model_id) don't appear in model/provider tab — this is expected
