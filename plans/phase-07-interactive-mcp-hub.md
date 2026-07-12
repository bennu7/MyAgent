# Phase 07 - Interactive MCP Hub

## Tujuan

Membangun MCP Hub di MyAgent agar user bisa menambah, mengatur, menguji, dan
memakai MCP server secara interaktif dari Settings maupun prompt chat. Fitur ini
juga memindahkan Exa ke jalur MCP (P3), serta menyediakan fondasi custom MCP
berbasis Python SDK untuk kebutuhan tool yang lebih rinci.

## Masalah Saat Ini

- MCP masih hardcoded untuk Context7 (`context7-tools.ts` hand-rolled HTTP client),
  belum generic untuk server lain.
- Exa masih diperlakukan sebagai search host/API biasa, bukan MCP server/tool.
- **Coupling bug:** disabling Exa via `mcp-enabled-exa` juga menghapus
  `webResearch`/`webFetch` dari agent tool list, padahal DuckDuckGo/Yahoo
  fallback ada dan working (`tools-resolver.ts:177-194`).
- **Dual source of truth:** MCP enable/disable tersebar di `app_settings`
  (`mcp-enabled-context7`, `mcp-enabled-exa`) — tidak ada single registry.
- `plugins` table ada di schema (migration 001) tapi UNUSED — sumber confusion.
- `permissions.mcp` flag ada di agent schema tapi **tidak di-enforce** di
  dispatch (`tool-dispatch.ts:370-385`).
- System prompt meng-hardcode `context7_*` tool names dan **always-injected**
  meski tool disabled (`system-prompt-service.ts:136, 183`).
- `toolRegistry` tidak punya `unregister()` — static singleton untuk process
  lifetime, tidak support dynamic register/unregister mid-run.
- Agent belum bisa menambah MCP server dari prompt secara aman dan terstruktur.
- UI Settings belum punya area khusus untuk melihat server MCP, status koneksi,
  tools yang tersedia, dan log error.

## Prinsip Desain

1. **Built-in tools = stable names, user MCP = namespaced** — `context7_*`
   tetap stabil; `mcp_<serverId>_<toolName>` hanya untuk user-added servers.
2. **Register-once, filter-at-resolve** — `toolRegistry` tetap static singleton;
   MCP enable/disable di-enforce via `tools-resolver`, bukan register/unregister.
3. **Single source of truth** — `mcp_servers.enabled` menggantikan
   `mcp-enabled-*` di `app_settings`.
4. **Exa != webResearch** — disabling Exa hanya drop Exa provider;
   `webResearch`/`webFetch` tetap hidup dengan DDG/Yahoo fallback.
5. **Transport abstraction** — `HttpStreamableTransport` di-extract dari
   `context7-tools.ts`; bukan full MCP spec client, tapi interface siap untuk
   transport lain.
6. **External budget** — web + context7 + mcp\_\* masuk budget bucket untuk
   prevent unlimited external calls.
7. **MCP adalah external capability layer**, bukan sekadar API key host.
8. Semua secret disimpan melalui safe storage atau env reference (`$KEY`),
   bukan plaintext di prompt/history.
9. Agent boleh mengusulkan MCP server dari prompt, tetapi install/run command
   tetap perlu approval user.
10. Default custom Python MCP memakai SDK stable `mcp>=1.27,<2`; v2 hanya
    experimental sampai stabil.

## Scope Fitur

### In Scope

- MCP registry schema dan penyimpanan config server.
- MCP client manager untuk HTTP (P0) dan stdio (P3).
- Tool helper untuk mengelola MCP dari agent (P3).
- Dynamic tool bridge dari discovered MCP tools ke agent runtime (P2).
- UI Settings untuk MCP Hub (P1-P2).
- Exa migration ke MCP path (P3).
- Custom Python MCP generator/template (P3).

### Out of Scope

- Marketplace publik MCP.
- Auto-install tanpa approval.
- Remote sandbox penuh untuk menjalankan MCP tidak tepercaya.
- Dukungan lengkap semua edge-case MCP spec v2 sebelum stabil.
- SSE long-lived + WebSocket transport (P3+ jika dibutuhkan).

## Arsitektur Target

```mermaid
flowchart TD
  subgraph "Static Registration (startup)"
    TR["toolRegistry<br/>singleton, stable names"]
  end

  subgraph "Per-Run Resolution"
    RES["tools-resolver<br/>filter by agent allowlist +<br/>mcp_servers.enabled + task-type"]
    DISP["tool-dispatch<br/>permissions.mcp check +<br/>external budget +<br/>route to handler"]
  end

  subgraph "MCP Layer"
    MGR["McpClientManager<br/>connect/discover/callTool"]
    HTTP["HttpStreamableTransport<br/>(Context7 pattern)"]
    STDIO["StdioTransport<br/>(P3)"]
    DB[("mcp_servers<br/>table")]
  end

  subgraph "Built-in Tools (stable names)"
    C7["context7_resolve_library_id<br/>context7_query_docs<br/>→ Mgr.callTool('context7', ...)"]
  end

  subgraph "User MCP (dynamic, P2)"
    DYN["mcp_<id>_<tool><br/>resolved per-run"]
  end

  DB --> MGR
  MGR --> HTTP
  MGR --> STDIO
  RES -->|"reads enabled"| DB
  RES --> TR
  DISP --> TR
  TR --> C7
  C7 --> MGR
  DISP -->|"mcp_* route"| MGR
  RES --> DYN
```

## Data Model

### `mcp_servers` (P0)

```sql
CREATE TABLE mcp_servers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  enabled INTEGER DEFAULT 1,
  transport TEXT NOT NULL DEFAULT 'http',  -- 'http' | 'stdio' | 'sse'
  url TEXT,
  command TEXT,
  args TEXT,          -- JSON array
  cwd TEXT,
  headers TEXT,       -- JSON object
  env TEXT,           -- JSON object (values may be $REF secrets)
  allowed_tools TEXT, -- JSON array, null = all
  disabled_tools TEXT,-- JSON array
  timeout_ms INTEGER DEFAULT 30000,
  sort_order INTEGER DEFAULT 0,
  is_builtin INTEGER DEFAULT 0,  -- 1 for first-party (Context7, Exa adapter)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

### `mcp_tools_cache` (P2)

```ts
interface McpToolCacheRow {
  serverId: string
  toolName: string
  displayName: string
  description?: string
  inputSchema: Record<string, unknown>
  enabled: boolean
  lastDiscoveredAt: string
}
```

### `mcp_server_logs` (P3 — hardening)

```ts
interface McpServerLogRow {
  id: string
  serverId: string
  level: 'info' | 'warn' | 'error'
  message: string
  metadata?: Record<string, unknown>
  createdAt: string
}
```

### Runtime Status (in-memory, tidak di-persist)

```ts
interface McpServerStatus {
  serverId: string
  connected: boolean
  lastError: string | null
  toolCount: number | null
  lastCheckedAt: string | null
}
```

## Dynamic Tool Naming

### Built-in (first-party) — stable names

Tool first-party TIDAK di-rename. Nama tetap stabil untuk kompatibilitas
system prompt, agent allowlist, dan runtime guards.

```txt
context7_resolve_library_id     (backend: McpClientManager.callTool)
context7_query_docs             (backend: McpClientManager.callTool)
```

### User-added MCP — namespaced

Format: `mcp_<serverId>_<toolName>`

```txt
mcp_exa_search                  (P3, Exa internal adapter)
mcp_csv_tools_preview_csv       (P3, user Python MCP)
```

Aturan:

- Normalize ke lowercase snake_case.
- Karakter selain huruf/angka diganti `_`.
- Jika bentrok, tambahkan suffix pendek dari server id atau hash.
- Tool tetap masuk category `mcp`.

### Kenapa tidak dual-register?

Dual-register `context7_*` + `mcp_context7_*` menyebabkan:

1. 2x tool schema ke model = token waste + confusion.
2. `toolRegistry` tidak punya `unregister()` — butuh scope creep untuk support.
3. System prompt meng-hardcode `context7_*` nama — rename = prompt rusak.
4. Runtime guard di `tool-dispatch.ts:880-896` cek `startsWith('context7_')` —
   rename = guard rusak.

Pola ini (built-in = stable, user = namespaced) dipakai Cursor, Continue, Cline.

## Transport Abstraction

### Interface

```typescript
interface McpTransport {
  connect(): Promise<void>
  close(): Promise<void>
  listTools(): Promise<McpToolInfo[]>
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>
}
```

### HttpStreamableTransport (P0)

Di-extract dari `context7-tools.ts:52-109`.

- `connect()`: POST `initialize` -> simpan `mcp-session-id` header.
- `callTool()`: POST `tools/call` dengan session header.
- Per-call session (Context7 pattern) — **documented as intentional** untuk
  short-lived session servers. Bukan hack, bukan temporary.
- `listTools()`: POST `tools/list`.

### StdioTransport (P3)

- Spawn child process (`command + args`).
- JSON-RPC over stdin/stdout.
- stderr captured untuk logging.
- Process lifecycle: kill on disconnect/app close.

### Yang TIDAK ada di scope awal

- SSE long-lived transport.
- WebSocket transport.
- Session pooling / reconnect policy kompleks.
- Full MCP spec v2 edge cases.

## McpClientManager

```typescript
class McpClientManager {
  // Map<serverId, { transport, status, lastError, tools? }>

  async connect(serverId: string): Promise<McpConnectResult>
  async disconnect(serverId: string): Promise<void>
  async testConnection(serverId: string): Promise<McpTestResult>
  async callTool(serverId: string, toolName: string, args: unknown): Promise<unknown>
  async discoverTools(serverId: string): Promise<McpToolInfo[]>
  getStatus(serverId: string): McpServerStatus
  getAllStatuses(): McpServerStatus[]
}
```

Manager meng-read config dari `mcp_servers` table, bukan hardcoded constants.

## Agent-Facing Tools (P3)

Tool helper yang akan tersedia untuk agent, diimplementasi dalam 3 batch:

### Batch 1 — Read-only (no approval)

| Tool               | Deskripsi                                   | Return                                                                 |
| ------------------ | ------------------------------------------- | ---------------------------------------------------------------------- |
| `mcp_list_servers` | List semua MCP server + status + toolCount  | `Array<{ id, name, enabled, transport, state, lastError, toolCount }>` |
| `mcp_list_tools`   | List discovered tools untuk server tertentu | `Array<{ name, description, enabled }>`                                |

### Batch 2 — Mutations (approval required)

| Tool                 | Deskripsi                                      | Approval                    |
| -------------------- | ---------------------------------------------- | --------------------------- |
| `mcp_add_server`     | Tambah MCP server baru                         | Yes — creates config        |
| `mcp_update_server`  | Update config server (url, headers, name, dll) | Yes — modifies config       |
| `mcp_enable_server`  | Enable server                                  | Yes — changes runtime state |
| `mcp_disable_server` | Disable server + disconnect                    | Yes — changes runtime state |
| `mcp_remove_server`  | Hapus server (non-builtin only)                | Yes — destructive           |

### Batch 3 — Execution + Scaffolding (approval required)

| Tool                       | Deskripsi                                                       | Approval                          |
| -------------------------- | --------------------------------------------------------------- | --------------------------------- |
| `mcp_call_tool`            | Ad-hoc call tool di server yang belum di-cache/dynamic-injected | Yes — executes external call      |
| `mcp_create_python_server` | Scaffold `.myagent/mcp/<id>/` dengan FastMCP                    | Yes — writes files + runs command |

### Catatan keamanan

- **Read-only tools** (Batch 1): tanpa approval, langsung jalan. Agent bisa
  introspect MCP registry kapan saja.
- **Mutation tools** (Batch 2): butuh approval via existing `ApprovalCard` UI.
  Reuse `permission:requested` event flow di `tool-dispatch.ts`.
- **`mcp_call_tool`** (Batch 3): untuk ad-hoc eksekusi tool yang belum
  di-inject sebagai dynamic tool (e.g., server yang baru ditambah tapi belum
  discovered, atau tool yang di-disable di config tapi user explicit minta).
  Tidak redundant dengan P2 dynamic dispatch karena P2 inject `mcp_<id>_<tool>`
  otomatis — `mcp_call_tool` adalah escape hatch untuk kasus edge.
- **`mcp_update_server`**: terima structured params (id, url, name, headers,
  dll), bukan raw JSON string. Approval card menampilkan diff config.
- Secret harus memakai placeholder seperti `$EXA_API_KEY`, lalu resolved dari
  safe storage/env saat runtime.

## Format Input Dari Prompt

### Natural Language

```txt
Tambahin MCP Exa. Pakai stdio, command npx, args -y exa-mcp-server,
env EXA_API_KEY dari setting.
```

### JSON Config

```json
{
  "id": "exa",
  "name": "Exa Search",
  "transport": "stdio",
  "command": "npx",
  "args": ["-y", "exa-mcp-server"],
  "env": {
    "EXA_API_KEY": "$EXA_API_KEY"
  },
  "enabled": true
}
```

### HTTP MCP Config

```json
{
  "id": "context7",
  "name": "Context7",
  "transport": "http",
  "url": "https://mcp.context7.com/mcp",
  "headers": {
    "CONTEXT7_API_KEY": "$CONTEXT7_API_KEY"
  },
  "enabled": true
}
```

## UI Settings - MCP Hub

### Lokasi

Tambahkan menu/tab baru di Settings:

```txt
Settings
- Models
- Routing
- Permissions
- MCP Hub
- Appearance
```

### Tampilan Utama (P1)

```txt
MCP Hub

[+] Add MCP Server     [Refresh All]

Server Cards
------------------------------------------------------------
Context7                         Enabled    Connected
https://mcp.context7.com/mcp      2 tools    Last checked 10s ago
[Tools] [Test] [Edit] [Disable]
------------------------------------------------------------
```

### Add MCP Server Modal (P2)

```txt
Add MCP Server

Mode:
( ) HTTP / SSE URL
( ) Command / stdio (P3)

Basic
Name:        [ Context7                ]
Server ID:   [ context7                ]
Description: [ Developer documentation  ]
Enabled:     [x]

Transport
Type:        [ http  v]
URL:         [ https://...              ]

Headers
CONTEXT7_API_KEY  [ $CONTEXT7_API_KEY    ] [secret]

Security
[x] Ask approval before first run
[x] Mask env values in logs

[Cancel] [Test Connection] [Save]
```

### Tools Drawer (P2)

```txt
MCP Tools - Context7

[Refresh Tools]

[x] resolve_library_id
    Resolve a package name to a Context7 library ID.
    Input: libraryName, query

[x] query_docs
    Retrieve documentation for a library.
    Input: libraryId, topic, tokens

[Save Tool Selection]
```

### Logs Drawer (P3)

```txt
MCP Logs - CSV Tools

12:10:44 info   Starting stdio server: uv run python server.py
12:10:45 info   Connected
12:10:45 info   Discovered 3 tools
12:14:02 error  Tool preview_csv failed: File not found

[Copy Logs] [Clear Logs]
```

### Chat Approval Card (P3)

Saat agent ingin menambah MCP dari prompt, tampilkan card:

```txt
MyAgent wants to add an MCP server

Name: Exa Search
Transport: stdio
Command: npx -y exa-mcp-server
Env: EXA_API_KEY=$EXA_API_KEY
Tools will be discovered after connection.

Risk:
- Runs an external command
- May access network
- Uses secret EXA_API_KEY

[Approve & Add] [Edit Config] [Reject]
```

## Custom Python MCP Generator (P3)

### Default Dependency

```txt
mcp>=1.27,<2
```

Jangan default ke v2 karena README v2 masih pre-release dan breaking-change
prone. Jika user memilih experimental, pin exact version:

```txt
mcp[cli]==2.0.0b1
```

### Struktur Folder Generated

```txt
.myagent/mcp/<server-id>/
- server.py
- requirements.txt
- README.md
- .env.example
```

### Contoh Generated Server

```python
from pathlib import Path
from mcp.server.fastmcp import FastMCP

mcp = FastMCP("Custom Tools")

@mcp.tool()
def read_text_file(path: str) -> dict:
    """Read a UTF-8 text file and return its content."""
    file_path = Path(path).expanduser().resolve()
    content = file_path.read_text(encoding="utf-8")
    return {
        "path": str(file_path),
        "content": content,
    }

if __name__ == "__main__":
    mcp.run()
```

## Exa Migration Plan (P3)

### Opsi A - External Exa MCP

- Simpan config stdio Exa MCP jika server/package resmi tersedia.
- Runtime launch via `command + args`.
- Discover tool dari MCP server.
- Tool agent menjadi `mcp_exa_*`.

### Opsi B - Internal MCP Adapter (recommended)

- Bundle adapter yang expose `exa_search`, `exa_fetch`.
- Handler tetap memanggil Exa API (existing `search-exa.ts`, `web-fetch.ts`).
- Register sebagai `mcp_servers` row dengan `is_builtin = 1`.
- `mcp-enabled-exa` di `app_settings` di-migrate ke `mcp_servers.enabled`.
- Lebih stabil untuk awal karena MyAgent mengontrol schema dan behavior.

## Rencana Implementasi

### P0 - Foundation: Transport + Manager + Context7 Rewire + Fix Coupling

**Goal:** Context7 jalan via manager, Exa coupling diputus, system prompt
dynamic, `mcp_servers` table created.

#### 1.1 DB Migration - `mcp_servers` table

- Migration 037: `DROP TABLE IF EXISTS plugins; CREATE TABLE mcp_servers (...)`.
- Seed Context7 row (`id='context7'`, `transport='http'`,
  `url='https://mcp.context7.com/mcp'`, `is_builtin=1`).
- Migrate `mcp-enabled-context7` dari `app_settings` -> `mcp_servers.enabled`.
- Delete `mcp-enabled-context7` dari `app_settings`.
- `mcp-enabled-exa` TETAP di `app_settings` (Exa bukan MCP server until P3).

#### 1.2 Extract `HttpStreamableTransport`

New file: `src/main/mcp/transports/http-streamable-transport.ts`

- Extract dari `context7-tools.ts:52-109`.
- Implement `McpTransport` interface.
- Per-call session pattern (Context7) documented as intentional.

#### 1.3 `McpClientManager`

New file: `src/main/mcp/mcp-client-manager.ts`

- `connect()`, `disconnect()`, `testConnection()`, `callTool()`,
  `discoverTools()`, `getStatus()`.
- Read config dari `mcp_servers` table.

#### 1.4 Rewire Context7 - stable names, new backend

- `context7-tools.ts`: tool definitions TETAP `context7_*`.
- Handler diubah: `mcpClientManager.callTool('context7', ...)`.
- `registerContext7Tools()` tetap register ke `toolRegistry` (static).

#### 1.5 Fix Exa coupling di resolver

`tools-resolver.ts:159-194`:

- **Before (buggy):** disabling Exa hides `webResearch`/`webFetch`.
- **After:** disabling Exa hanya hides `exa_*` tools.
  `webResearch`/`webFetch` ALWAYS visible (DDG/Yahoo fallback).
- Context7 enable check: read dari `mcp_servers.enabled`, bukan
  `app_settings`.

Also update `tool-dispatch.ts:880-896` runtime re-check:

- Read dari `mcp_servers` table, bukan `app_settings`.

#### 1.6 Enforce `permissions.mcp` at dispatch

`tool-dispatch.ts` - add before `toolRegistry.execute()`:

```typescript
if ((tc.name.startsWith('context7_') || tc.name.startsWith('mcp_')) && !permissions.mcp) {
  isBlockedOrDenied = true
  result = { error: 'MCP tools are not permitted for this agent.' }
}
```

#### 1.7 Dynamic system prompt guidance + MCP live summary

`system-prompt-service.ts`:

- Hapus hardcoded Context7 guidance dari static `buildSystemPrompt` body
  (lines 136, 183).
- Extend `buildResolvedToolGuidance()` untuk conditionally mention
  context7/web tools berdasarkan resolved tool names.
- **MCP live summary injection:** Inject satu baris ringkasan status MCP Hub
  ke system prompt setiap run, sehingga agent self-aware tanpa perlu call tool:

  ```
  [MCP Hub] 2 servers: Context7 (enabled, http, 2 tools), Custom API (enabled, stdio, error: ENOENT). Use mcp_list_servers for details.
  ```

  - Dibaca dari `mcpServerService.listServers()` + `mcpClientManager.getAllStatuses()`.
  - Hanya ~50 token, efek: agent tahu MCP apa yang aktif/error tanpa tool call.
  - Agent tidak akan fallback ke "cari file config MCP di filesystem".
  - Jika tidak ada server terdaftar: skip injection (tidak inject baris kosong).

#### P0 Acceptance Criteria

- [ ] Context7 tools work via `McpClientManager` (no behavior change for user).
- [ ] `mcp_servers` table created, `plugins` table dropped.
- [ ] `mcp-enabled-context7` migrated to `mcp_servers.enabled`.
- [ ] Disabling Exa does NOT hide `webResearch`/`webFetch`.
- [ ] System prompt only mentions Context7 when tools are resolved.
- [ ] **System prompt includes MCP Hub live summary** (server list + status).
- [ ] `permissions.mcp = false` blocks MCP tool calls at dispatch.
- [ ] No crash when Context7 server is unreachable.

---

### P1 - Resolver Unification + External Budget + IPC + Settings UI

**Goal:** MCP Hub UI functional, resolver reads from `mcp_servers`, external
budget prevents loops.

#### 2.1 Resolver reads `mcp_servers.enabled`

Generalize Context7 enable check:

```typescript
const mcpServers = getEnabledMcpServers()
// Filter: keep tool if it doesn't start with known mcp prefix
// OR its prefix matches an enabled server
```

#### 2.2 External tool budget

Extend `web-budget.ts`:

```typescript
export function isExternalToolName(name: string): boolean {
  return isWebToolName(name) || name.startsWith('context7_') || name.startsWith('mcp_')
}
```

- Context7: max N calls per run (default 10).
- MCP: max N calls per run per server (default 10).
- Web + MCP combined external budget per round.

#### 2.3 IPC handlers

```typescript
mcp:list-servers        -> McpServerConfig[]
mcp:get-server          -> McpServerConfig
mcp:add-server          -> { success, error }
mcp:update-server       -> { success, error }
mcp:remove-server       -> { success, error }
mcp:set-enabled         -> { success, error }
mcp:test-connection     -> { success, status, toolCount, error }
mcp:discover-tools      -> McpToolInfo[]
mcp:get-status          -> McpServerStatus
```

#### 2.4 Settings UI - MCP Hub tab

- Server cards with status (connected/error/disabled).
- Enable/disable toggle.
- Test connection button.
- Tool count display.
- Add/Edit modal (HTTP URL only in P1).
- No logs drawer yet (in-memory `lastError` shown in card).

#### P1 Acceptance Criteria

- [ ] User can enable/disable Context7 from MCP Hub UI.
- [ ] User can test Context7 connection and see status.
- [ ] Resolver reads enable state from `mcp_servers` table.
- [ ] External budget limits Context7 + web calls per run.
- [ ] MCP Hub UI shows real-time status.
- [ ] No regression in existing agent runs.

---

### P2 - User-Added HTTP MCP + Dynamic Tool Names

**Goal:** User can add custom HTTP MCP servers, tools discovered and registered
dynamically.

#### 3.1 Dynamic tool registration

- `mcpClientManager.discoverTools()` -> `tools/list` response.
- Register discovered tools: `mcp_<serverId>_<toolName>`.
- Registration is **session-scoped** (resolved per agent run, not globally
  mutated).
- Tools filtered through `allowedTools`/`disabledTools` per server config.

#### 3.2 Dynamic tool dispatch

`tool-dispatch.ts` - add MCP routing:

```typescript
if (tc.name.startsWith('mcp_')) {
  const { serverId, toolName } = parseMcpToolName(tc.name)
  result = await mcpClientManager.callTool(serverId, toolName, tc.args)
}
```

#### 3.3 Tool cache

`mcp_tools_cache` table - persist discovered tools for UI display without
re-connecting.

#### 3.4 UI enhancements

- Add MCP Server modal (HTTP/SSE URL).
- Tools drawer (enable/disable per tool).
- Refresh tools button.

#### P2 Acceptance Criteria

- [ ] User can add custom HTTP MCP server via UI.
- [ ] Tools discovered and visible to agent.
- [ ] Agent can call `mcp_<serverId>_<tool>` and receive results.
- [ ] Disabling a server hides its tools from next agent run.
- [ ] Per-tool enable/disable works.

---

### P3 - Stdio + Agent Tools + Exa Adapter + Python Generator + Hardening

**Goal:** Full MCP support (stdio), agent self-aware via tools, Exa as MCP,
custom Python MCP, production hardening.

#### 4.0 System Prompt MCP Awareness (backport ke P0)

**Already backported to P0 1.7.** Agent menerima MCP Hub live summary di
system prompt setiap run. P3 agent tools (Batch 1) adalah complementary
drill-down — agent bisa query detail via tool call.

#### 4.1 Stdio transport

`StdioTransport` implements `McpTransport`:

- Spawn child process (`command + args`).
- JSON-RPC over stdin/stdout.
- stderr captured untuk logging.
- Process lifecycle management (kill on disconnect/app close).
- Reconnect policy: max 3 retries dengan exponential backoff.

#### 4.2 Agent Helper Tools — Batch 1 (Read-only)

**No approval required.** Agent bisa introspect MCP registry kapan saja.

New file: `src/main/tools/mcp-agent-tools.ts`

##### `mcp_list_servers`

```typescript
{
  name: 'mcp_list_servers',
  description: 'List all MCP servers registered in MyAgent MCP Hub with their ' +
    'runtime status (connected/error/idle), enabled state, transport type, ' +
    'and tool count. Use this when the user asks about MCP servers or their status.',
  parameters: { type: 'object', properties: {} }
}
```

Return: `Array<{ id, name, enabled, transport, url?, command?, state, lastError?, toolCount }>`

##### `mcp_list_tools`

```typescript
{
  name: 'mcp_list_tools',
  description: 'List discovered tools for a specific MCP server. Each tool ' +
    'includes name, description, and enabled/disabled state. Use after ' +
    'mcp_list_servers to drill down into a specific server.',
  parameters: {
    type: 'object',
    properties: {
      serverId: { type: 'string', description: 'Server ID from mcp_list_servers' }
    },
    required: ['serverId']
  }
}
```

Return: `Array<{ name, description?, enabled }>`

Implementation: reads from `mcp_tools_cache` table (sync, no network call).

#### 4.3 Agent Helper Tools — Batch 2 (Mutations, approval required)

**Approval required.** Reuse `permission:requested` event flow di
`tool-dispatch.ts`. Approval card shows config diff.

##### `mcp_add_server`

Accepts structured params (id, name, transport, url/command, headers, env,
timeoutMs). Calls `mcpServerService.addServer()`. After add, triggers
`mcpClientManager.discoverTools()` to populate cache.

##### `mcp_update_server`

Accepts `id` + partial patch (url, name, headers, env, timeoutMs, dll).
Calls `mcpServerService.updateServer()`. After update, disconnects old
connection and re-discovers tools.

**Structured params, bukan raw JSON string.** Approval card shows before/after
diff. Secret values masked in approval display.

##### `mcp_enable_server` / `mcp_disable_server`

Accepts `id`. Calls `mcpServerService.setEnabled()`. Disable triggers
`mcpClientManager.disconnect()`. Enable does NOT auto-connect (lazy connect
on next discovery/dispatch).

##### `mcp_remove_server`

Accepts `id`. Rejects builtin servers. Calls `mcpServerService.removeServer()`.
Disconnects first. Deletes from `mcp_tools_cache` via FK cascade.

#### 4.4 Agent Helper Tools — Batch 3 (Execution + Scaffolding)

**Approval required.** Higher risk operations.

##### `mcp_call_tool`

Escape hatch for ad-hoc tool execution. Accepts `serverId`, `toolName`,
`args`. Calls `mcpClientManager.callTool()` directly.

Use case: tool belum di-inject sebagai dynamic tool (P2), atau user explicit
minta agent test tool yang di-disable. Not redundant with P2 — P2 handles
auto-injected `mcp_<id>_<tool>` tools; `mcp_call_tool` is manual override.

##### `mcp_create_python_server`

Scaffold `.myagent/mcp/<server-id>/` dengan FastMCP template. See section
"Custom Python MCP Generator" below.

#### 4.5 Exa internal MCP adapter

Opsi B (recommended):

- Bundle adapter yang expose `exa_search`, `exa_fetch`.
- Handler tetap call Exa API (existing `search-exa.ts`, `web-fetch.ts`).
- Register sebagai `mcp_servers` row dengan `is_builtin = 1`.
- Migrate `mcp-enabled-exa` dari `app_settings` -> `mcp_servers.enabled`.
- Lebih stabil untuk awal karena MyAgent mengontrol schema dan behavior.

#### 4.6 Custom Python MCP generator

`mcp_create_python_server` - scaffold `.myagent/mcp/<server-id>/` dengan
`mcp>=1.27,<2`.

#### 4.7 Hardening

- `mcp_server_logs` table - persistent ring buffer (max 1000 entries/server).
- Timeout per server/tool (default 30s, configurable per server).
- Restart policy untuk stdio: max 3 retries, exponential backoff.
- Audit trail untuk add/update/delete (log level: info).
- Reconnect policy untuk stdio servers (auto-restart on crash).
- Rich error context: `mcp_list_servers` return `lastError` with actionable
  message (deferred from Batch 1 — minimal error message first, enhanced
  context in hardening phase).

#### P3 Acceptance Criteria

- [ ] **System prompt includes MCP Hub live summary** (backported from P0).
- [ ] Agent can call `mcp_list_servers` and receive server list + status.
- [ ] Agent can call `mcp_list_tools` and receive tool list for a server.
- [ ] Agent can add/update/enable/disable/remove MCP server via tool (with approval).
- [ ] Agent can call `mcp_call_tool` for ad-hoc execution (with approval).
- [ ] User can add stdio MCP server (e.g., Exa via npx).
- [ ] Exa available as MCP tool.
- [ ] Agent can suggest MCP server from prompt (with approval).
- [ ] Python MCP scaffold generated correctly.
- [ ] MCP errors logged and visible in UI (logs drawer).
- [ ] App does not crash when MCP server fails.

## File/Area Yang Kemungkinan Diubah

```txt
src/main/db.ts                                    (P0: migration 037, 038)
src/main/mcp/mcp-client-manager.ts                (P0: new)
src/main/mcp/transports/http-streamable-transport.ts (P0: new)
src/main/mcp/transports/stdio-transport.ts        (P3: new)
src/main/mcp/types.ts                             (P0: new, shared types)
src/main/mcp/tool-name.ts                         (P2: new)
src/main/mcp/dynamic-tools.ts                     (P2: new)
src/main/tools/context7-tools.ts                  (P0: rewire to manager)
src/main/tools/tool-registry.ts                   (no change - static)
src/main/tools/mcp-agent-tools.ts                 (P3: new — agent-facing tools)
src/main/agent/execution/tools-resolver.ts        (P0: fix Exa coupling, P2: inject dynamic)
src/main/agent/execution/tool-dispatch.ts         (P0: perms.mcp + re-check, P2: mcp_* route)
src/main/agent/budget/web-budget.ts               (P1: external budget)
src/main/services/system-prompt-service.ts        (P0: dynamic guidance + MCP summary)
src/main/ipc/mcp-ipc.ts                           (P1: new, P2: cached tools handlers)
src/main/ipc/settings-ipc.ts                      (P0: remove mcp-enabled-* refs)
src/preload/index.ts                              (P1: MCP API bridge)
packages/shared/src/types/ipc.d.ts                (P1: MCP types)
src/renderer/src/components/settings/MCPToolsSettings.tsx (P1-P2: UI)
src/renderer/src/components/settings/*            (P1-P2: UI)
src/renderer/src/stores/mcp-store.ts              (P1: new, P2: tool cache)
```

## Risiko & Mitigasi

| Risiko                                | Mitigasi                                                                                  |
| ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Stdio dari command tidak tepercaya    | Approval wajib, tampilkan command lengkap, restrict cwd, log command, allow disable cepat |
| Secret bocor ke prompt/log            | Env reference, safe storage, masking di IPC/log/tool result                               |
| Dynamic tool name bentrok             | Normalize + namespace server id + collision suffix                                        |
| SDK Python v2 breaking changes        | Default `mcp>=1.27,<2`, v2 hanya experimental dengan exact pin                            |
| MCP server lambat/hang                | Timeout, cancellation, process cleanup, status unhealthy                                  |
| Agent kebanjiran tools (quality drop) | External budget, opt-in per server, allowedTools filter                                   |
| MCP error crash app                   | Try-catch di manager, fallback to "tool unavailable", never throw to agent runtime        |

## Testing Plan

### P0

- Unit test: `HttpStreamableTransport` (mock HTTP).
- Integration test: Context7 via `McpClientManager` (real call, disposable).
- Regression test: existing Context7 tools tetap kompatibel.
- Unit test: Exa disable does NOT hide `webResearch`/`webFetch`.
- Unit test: `permissions.mcp = false` blocks MCP calls.

### P1

- Unit test: resolver reads `mcp_servers.enabled`.
- Unit test: external budget limits context7 + web calls.
- Integration test: IPC list/test/set-enabled.
- Renderer test: MCP Hub settings UI.

### P2

- Integration test: add custom HTTP MCP, discover tools, call tool.
- Unit test: tool name normalization + collision suffix.
- Unit test: per-tool enable/disable filtering.

### P3

- Unit test: `mcp_list_servers` returns correct server list + status.
- Unit test: `mcp_list_tools` returns cached tools for a server.
- Unit test: `mcp_add_server` / `mcp_update_server` / `mcp_remove_server` with
  approval flow.
- Unit test: `mcp_enable_server` / `mcp_disable_server` toggles state + disconnects.
- Unit test: `mcp_call_tool` routes to `mcpClientManager.callTool`.
- Unit test: system prompt MCP summary injection (correct format, skip when empty).
- Integration test: fake stdio MCP server.
- Integration test: Exa internal adapter.
- Integration test: Python MCP scaffold generation.
- Unit test: timeout, restart policy, log ring buffer.

## Open Questions

- Exa akan memakai external MCP package tertentu atau internal adapter dulu?
  -> **Decided: internal adapter (Opsi B) di P3.**
- Apakah MCP server global per app atau bisa per project?
  -> **Decided: global config di v1, per-project belakangan.**
- Apakah custom generated MCP disimpan di project `.myagent/mcp` atau app data
  global? -> **Open (decide di P3).**
- Apakah user boleh share/export MCP config tanpa secret?
  -> **Open (decide di P3).**
- Apakah permission MCP perlu dibuat granular per server/tool?
  -> **Open (decide di P2/P3).**

## Comparison: Plan Lama vs Revised

| Item                   | Plan lama                         | Revised                                                                                |
| ---------------------- | --------------------------------- | -------------------------------------------------------------------------------------- |
| Context7 tool names    | `mcp_context7_*` (dual-register)  | stable `context7_*` (rewire backend only)                                              |
| `mcp_*` naming         | semua server                      | user MCP only                                                                          |
| Registry mutate        | unregister on disable (live yank) | resolver + enabled check; refresh antar run                                            |
| DB tables              | 3 tables di phase 1               | `mcp_servers` only di P0; cache P2; logs P3                                            |
| `plugins` table        | tidak disinggung                  | dropped di P0                                                                          |
| Enable flags           | baru + old `mcp-enabled-*`        | single truth `mcp_servers.enabled`, migrate di P0                                      |
| Exa disable coupling   | status quo                        | putus di P0 (`webResearch`/`webFetch` survive)                                         |
| `permissions.mcp`      | tidak disinggung                  | enforce di P0                                                                          |
| System prompt          | hardcoded, always-inject          | dynamic di P0 (conditional on resolved tools)                                          |
| External budget        | tidak disinggung                  | P1 (`isExternalToolName()` covering web+context7+mcp)                                  |
| Exa as MCP             | Phase 6                           | P3 (internal adapter)                                                                  |
| Stdio                  | Phase 2                           | P3                                                                                     |
| Transport              | full spec implied                 | HTTP only P0, interface ready for stdio                                                |
| Slice 1 success metric | "dynamic bridge works"            | "Context7 via manager + test/enable di UI + no rename regression + Exa coupling fixed" |

## Changelog

### 2026-07-12 — P3 revision (batch strategy + MCP summary)

- **Backported** system prompt MCP live summary to P0 1.7 (was P3, now P0).
- **Added batch strategy** to P3 agent tools: Batch 1 (read-only), Batch 2
  (mutations), Batch 3 (execution + scaffolding).
- **Added missing tools**: `mcp_enable_server`, `mcp_disable_server` (were
  absent from plan 4.3).
- **Clarified** `mcp_update_server`: accepts structured params, not raw JSON.
- **Clarified** `mcp_call_tool`: escape hatch for ad-hoc calls, not redundant
  with P2 dynamic dispatch.
- **Removed** `mcp_test_server` from agent tools — agent gets status from
  `mcp_list_servers` return value. Testing is a UI operation.
- **Added** rich error context to P3.7 hardening (deferred from Batch 1).
- **Updated** file area list with P2 new files + P3 new file
  (`mcp-agent-tools.ts`).
