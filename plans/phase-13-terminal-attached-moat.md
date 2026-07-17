# PHASE-13: Terminal-Attached AI Moat

> **Status:** Planned  
> **Priority:** High (core product differentiator)  
> **Dependencies:** Phase 3B (Terminal MVP), Phase 3C (Terminal Tools & Safety Approval), PRD §1.1  
> **Target:** MyAgent menjadi workspace di mana AI **menempel** ke sesi PTY yang sudah user login — bukan spawn shell baru tiap perintah  
> **Created:** 16 July 2026  
> **Branch konteks:** `feat/tool-call-improvements`  
> **Related:** [`PRD.md` §1.1](../PRD.md#11-product-positioning--terminal-attached-ai), [`plans/phase-08-terminal-output-optimizer.md`](./phase-08-terminal-output-optimizer.md)

---

## 1. Executive Summary

**Tagline:** _Login once. Agent stays in your shell._

MyAgent sudah punya fondasi terminal-attached AI: PTY persisten (`node-pty`), `terminal_exec` / `terminal_send_input`, deteksi prompt interaktif (`mysql>`, `psql`, REPL), dan firewall credential via `waitingForManualInput`. Namun **moat ini belum terasa di UX** — user tidak selalu tahu sesi mana yang dipakai agent, sesi hilang setelah restart, dan workflow interaktif masih butuh penjelasan panjang di chat.

Phase 13 menguatkan **tiga pilar** yang membedakan MyAgent dari OpenCode dan coding agent umum:

| Pilar                              | Masalah hari ini                                        | Outcome                                                     |
| ---------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------- |
| **M1 — Session Binding UX**        | Agent pakai "terminal pertama aktif" tanpa transparansi | User selalu tahu agent nempel ke terminal yang mereka lihat |
| **M2 — Log Persistence & Restore** | Restart app = login ulang ke DB/SSH                     | Scrollback & metadata sesi survive restart                  |
| **M3 — Interactive Playbooks**     | User harus menjelaskan "saya sudah di mysql>" tiap sesi | Playbook = asumsi prompt + hint agent, tanpa credential     |

**Core philosophy:**

> Multi-provider adalah table stakes. **Terminal yang tetap stay** adalah alasan MyAgent ada.

---

## 2. Positioning & Competitive Frame

### 2.1 Masalah yang kita solve (bukan kompetitor)

| Skenario                             | Coding agent umum                     | MyAgent (target Phase 13)                        |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------ |
| Sudah login MySQL / PostgreSQL / SSH | Credential di prompt atau login ulang | Agent kirim ke **prompt aktif**                  |
| Password / 2FA                       | Sering masuk history                  | User ketik manual; agent hanya detect wait state |
| Context `mysql>`, `=>`, `sqlite>`    | Hilang tiap command                   | **Tetap stay** di REPL yang sama                 |
| Multi-tab terminal                   | Agent bisa salah sesi                 | Binding eksplisit per chat session               |
| Restart aplikasi                     | Context hilang total                  | Log + metadata restore                           |

### 2.2 Foundation yang sudah ada

| Capability                                   | Status     | File                                                               |
| -------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| PTY persisten per project                    | ✅         | `src/main/terminal/terminal-manager.ts`                            |
| Resolve session (first active / spawn baru)  | ✅ Partial | `src/main/tools/terminal/terminal-session-resolver.ts`             |
| Interactive prompt detection                 | ✅         | `src/main/tools/terminal/terminal-output-parser.ts`                |
| Manual input firewall                        | ✅ Partial | `terminal-exec-handler.ts` → `waitingForManualInput`               |
| DB `terminal_sessions` + `terminal_commands` | ✅         | `001_initial_schema.sql`, `010_create_terminal_commands_table.sql` |
| System prompt: filesystem ≠ terminal         | ✅         | `src/main/services/system-prompt-service.ts`                       |
| Explicit session bind per chat               | ❌         | —                                                                  |
| Scrollback persist across restart            | ❌         | —                                                                  |
| Playbook templates                           | ❌         | —                                                                  |

### 2.3 Anti-goals

- ❌ Menjadi "OpenCode dengan Electron"
- ❌ Feature race jumlah model / provider
- ❌ Memaksa agent tahu username/password
- ❌ Spawn shell baru saat sesi interaktif user sudah ada

---

## 3. Arsitektur Solusi

```mermaid
flowchart TD
    subgraph M1 ["M1 — Session Binding UX"]
        U[User picks terminal] --> B[chat_sessions.bound_terminal_id]
        B --> A[Agent context terminalSessionId]
        A --> UI[Chat bar: Agent → Terminal #2 mysql>]
    end

    subgraph M2 ["M2 — Log Persistence"]
        PTY[PTY output] --> BUF[Ring buffer + periodic flush]
        BUF --> DB[(terminal_session_logs)]
        DB --> REST[Restore scrollback on app start]
    end

    subgraph M3 ["M3 — Playbooks"]
        PB[.workspace/playbooks/*.yaml] --> PICK[Playbook picker in chat]
        PICK --> HINT[System prompt injection]
        HINT --> A
    end

    M1 --> M3
    M2 --> M1
```

---

## 4. M1 — Terminal Session Binding UX

**Target effort:** 1 PR, ~6–8 jam  
**Priority:** P0 (langsung terasa di daily use)

### 4.1 Masalah

`resolveSession()` saat ini:

- Jika `sessionId` tidak di-pass → pakai **sesi aktif pertama** (`activeSessions[0]`)
- Jika tidak ada sesi → **spawn "Agent Terminal"** baru (bukan terminal user)

User dengan 2+ tab terminal (mis. shell + mysql) tidak tahu agent menulis ke mana. Chat session tidak menyimpan preferensi terminal.

### 4.2 Desain

#### Data model

Tambah kolom di `chat_sessions` (atau settings JSON per session):

```typescript
interface ChatSessionTerminalBinding {
  boundTerminalSessionId: string | null
  /** When true, agent must not auto-spawn; fail with hint if unbound */
  requireExplicitBinding?: boolean
}
```

#### Runtime contract

- `agent.execute` payload membawa `terminalSessionId` dari binding chat session
- `resolveSession(sessionId, projectRoot)` — jika `sessionId` null dan `requireExplicitBinding`:
  - return error ramah: "Pilih terminal di chat bar sebelum menjalankan perintah shell"
- Jangan auto-spawn untuk agent run jika user sudah punya ≥1 sesi aktif (configurable)

#### UI

| Surface                  | Perubahan                                                        |
| ------------------------ | ---------------------------------------------------------------- |
| **Chat input bar**       | Dropdown "Terminal: #1 dev shell ▾" — sync dengan right-dock tab |
| **Chat header / status** | Saat agent run: pill `Agent → Terminal #2 (mysql>)`              |
| **Tool call accordion**  | Badge `PTY` vs `FS` pada tiap tool (terminal_* vs readFile/git)  |
| **Right dock**           | Highlight border pada tab terminal yang ter-bind                 |

#### Prompt state display

Expose `currentPrompt` dari `getPromptInfo()` ke renderer (IPC poll atau event on tool result):

- Contoh label: `mysql>` prod_db, `user@staging:~$`, `sqlite>`

### 4.3 Files utama

| Area             | Path                                                                          |
| ---------------- | ----------------------------------------------------------------------------- |
| Session resolver | `src/main/tools/terminal/terminal-session-resolver.ts`                        |
| Agent context    | `src/main/agent/runtime/context.ts`, `preparer.ts`                            |
| IPC              | `src/main/ipc/terminal-ipc.ts`, `packages/shared/src/types/ipc/terminal.d.ts` |
| DB migration     | `src/main/db/migrations/sql/011_chat_session_terminal_binding.sql`            |
| Chat UI          | `src/renderer/src/components/chat/ChatInputBar.tsx`, `ChatTopBar.tsx`         |
| Store            | `src/renderer/src/stores/chat-session-store.ts`                               |

### 4.4 Kriteria sukses M1

- [ ] User bisa bind terminal per chat session; binding persist setelah restart app
- [ ] Agent `terminal_exec` selalu ke bound session (bukan random first-active)
- [ ] UI menampilkan terminal + prompt state saat agent berjalan
- [ ] Jika bound session ended → error jelas + CTA pilih terminal lain

---

## 5. M2 — Terminal Log Persistence & Session Restore

**Target effort:** 1–2 PR, ~10–14 jam  
**Priority:** P1  
**Depends:** M1 (metadata binding mempermudah restore UX)

### 5.1 Masalah

- PTY scrollback hanya di memory — app quit = hilang
- User login manual ke MySQL/SSH harus diulang
- `terminal_commands` sudah log per-command ke file, tapi **bukan** full session scrollback

### 5.2 Desain

#### Storage strategy (rekomendasi default)

| Layer    | Isi                                 | Lokasi                                      |
| -------- | ----------------------------------- | ------------------------------------------- |
| **Hot**  | Last N KB scrollback per session    | In-memory ring buffer (existing)            |
| **Warm** | Periodic flush setiap 30s atau 64KB | `~/.myagent/terminal-logs/{sessionId}.log`  |
| **Cold** | Metadata sesi                       | SQLite `terminal_sessions` extended columns |

Extended columns:

```sql
ALTER TABLE terminal_sessions ADD COLUMN last_prompt TEXT;
ALTER TABLE terminal_sessions ADD COLUMN last_prompt_at DATETIME;
ALTER TABLE terminal_sessions ADD COLUMN scrollback_path TEXT;
ALTER TABLE terminal_sessions ADD COLUMN playbook_id TEXT; -- M3 link
```

#### Restore behavior on app start

1. Load `terminal_sessions` where `status = 'active'` → mark `detached` (PTY process gone)
2. Tampilkan sesi di UI sebagai **"Restored (read-only log)"** dengan tombol "Respawn shell"
3. Respawn: PTY baru, cwd dari metadata, inject last 4KB scrollback ke xterm sebagai context visual
4. **Tidak** claim bisa reattach ke proses lama (platform limitation — dokumentasikan jujur)

#### Credential firewall (tetap)

- Log file di-mask dengan `maskSecrets()` (sudah ada di `terminal-manager.ts`)
- Password lines dari manual input tidak masuk tool result ke model

### 5.3 Files utama

| Area        | Path                                                           |
| ----------- | -------------------------------------------------------------- |
| PTY manager | `src/main/terminal/terminal-manager.ts`                        |
| Log writer  | `src/main/terminal/terminal-log-persister.ts` (baru)           |
| Migrations  | `src/main/db/migrations/sql/012_terminal_session_metadata.sql` |
| IPC         | `terminal-ipc.ts` — `getScrollback`, `respawnSession`          |
| Renderer    | `useXterm.ts`, `TerminalPane.tsx`                              |

### 5.4 Kriteria sukses M2

- [ ] Scrollback ≥ last 256KB per session survive app restart (file-backed)
- [ ] UI menampilkan restored sessions dengan label jelas
- [ ] Respawn menghasilkan PTY baru di cwd yang sama
- [ ] Secrets masked di log files (regression test)

---

## 6. M3 — Interactive Session Playbooks

**Target effort:** 1–2 PR, ~8–12 jam  
**Priority:** P1  
**Depends:** M1 (binding), optional M2 (restore playbook_id)

### 6.1 Masalah

User workflow tipikal:

```
1. Buka terminal, login manual ke mysql staging
2. Chat: "tolong audit tabel orders yang lambat"
```

Agent sering:

- Exit CLI dulu lalu improvisasi shell command
- Minta credential
- Tidak tahu bahwa prompt sudah di `mysql>`

### 6.2 Desain playbook

#### File format (per project)

`.workspace/playbooks/mysql-staging.yaml`:

```yaml
id: mysql-staging
label: MySQL Staging
description: User already logged in to staging MySQL CLI
expected_prompt_patterns:
  - 'mysql>'
  - 'MariaDB'
bound_terminal_hint: true
agent_guidance_en: |
  The active terminal is already inside the MySQL/MariaDB CLI.
  Send SQL directly via terminal_exec. Do not run mysql -u -p or OS shell commands.
  Do not exit unless the user explicitly asks.
agent_guidance_id: |
  Terminal aktif sudah berada di CLI MySQL/MariaDB.
  Kirim SQL langsung via terminal_exec. Jangan jalankan mysql -u -p atau perintah shell OS.
  Jangan exit kecuali user meminta.
disallowed_tools_before_validation: [] # rankFilesBySize still OK — filesystem independent
credential_fields: [] # MUST stay empty — never store secrets
```

Built-in templates (shipped): `mysql-local`, `psql`, `sqlite`, `ssh-generic`, `plain-shell`.

#### Runtime injection

Saat user pilih playbook di chat bar:

1. Set `chat_session.playbook_id`
2. `preparer.ts` inject `agent_guidance_{en|id}` ke system prompt
3. Optional: validate `expected_prompt_patterns` against live `currentPrompt` — warning jika mismatch ("Sepertinya kamu belum di mysql>")

#### UI

- Playbook picker di `ChatInputBar` (sebelah terminal binding dropdown)
- Status: `Playbook: MySQL Staging ✓` atau `⚠ Prompt tidak cocok`

### 6.3 Files utama

| Area            | Path                                           |
| --------------- | ---------------------------------------------- |
| Playbook loader | `src/main/services/playbook-service.ts` (baru) |
| Types           | `packages/shared/src/types/playbook.ts` (baru) |
| Preparer        | `src/main/agent/runtime/preparer.ts`           |
| System prompt   | `src/main/services/system-prompt-service.ts`   |
| UI              | `ChatInputBar.tsx`, playbook picker component  |
| Storage         | `.workspace/playbooks/` (project-local)        |

### 6.4 Kriteria sukses M3

- [ ] User pilih playbook → agent guidance ter-inject tanpa mengetik panjang
- [ ] Playbook tidak boleh menyimpan credential (validator di loader)
- [ ] Prompt mismatch → warning UI, bukan silent fail
- [ ] Minimal 3 built-in templates + 1 custom project playbook contoh

---

## 7. Rencana Implementasi (PR DAG)

| PR   | Milestone | Judul                                               | Files utama                                                     | Depends |
| ---- | --------- | --------------------------------------------------- | --------------------------------------------------------------- | ------- |
| PR-1 | M1        | Chat session terminal binding (DB + IPC)            | migration, `chat-session-store`, `terminal-session-resolver`    | —       |
| PR-2 | M1        | Terminal binding UI + agent context wire-up         | `ChatInputBar`, `ChatTopBar`, `preparer.ts`, `agent-runtime.ts` | PR-1    |
| PR-3 | M1        | Tool call badges (PTY vs FS) + prompt state display | `MessageItem`, terminal IPC events                              | PR-2    |
| PR-4 | M2        | Terminal scrollback persister (file-backed)         | `terminal-log-persister.ts`, `terminal-manager.ts`              | PR-1    |
| PR-5 | M2        | Session restore + respawn UX                        | `terminal-ipc`, `TerminalPane`, `useXterm`                      | PR-4    |
| PR-6 | M3        | Playbook service + built-in templates               | `playbook-service.ts`, `.workspace/playbooks/`                  | PR-2    |
| PR-7 | M3        | Playbook picker UI + preparer injection             | `ChatInputBar`, `preparer.ts`                                   | PR-6    |

**Urutan eksekusi disarankan:** PR-1 → PR-2 → PR-3 (M1 complete) → PR-4 → PR-5 (M2) paralel PR-6 → PR-7 (M3).

---

## 8. File Kunci Terdampak

| Area             | Path                                                                  |
| ---------------- | --------------------------------------------------------------------- |
| PTY core         | `src/main/terminal/terminal-manager.ts`                               |
| Session resolve  | `src/main/tools/terminal/terminal-session-resolver.ts`                |
| Terminal exec    | `src/main/tools/terminal/terminal-exec-handler.ts`                    |
| Output parser    | `src/main/tools/terminal/terminal-output-parser.ts`                   |
| Agent preparer   | `src/main/agent/runtime/preparer.ts`                                  |
| Agent context    | `src/main/agent/runtime/context.ts`                                   |
| System prompt    | `src/main/services/system-prompt-service.ts`                          |
| Terminal IPC     | `src/main/ipc/terminal-ipc.ts`                                        |
| DB migrations    | `src/main/db/migrations/sql/`                                         |
| Chat UI          | `src/renderer/src/components/chat/`                                   |
| Terminal UI      | `src/renderer/src/components/terminal/`, `hooks/terminal/useXterm.ts` |
| Workspace layout | `src/renderer/src/hooks/shell/useWorkspaceLayout.ts`                  |
| Tests            | `src/main/ipc/__tests__/`, `src/main/tools/terminal/__tests__/`       |

---

## 9. Keputusan Desain Terbuka

| #   | Pertanyaan                      | Opsi                                 | Rekomendasi default                                              |
| --- | ------------------------------- | ------------------------------------ | ---------------------------------------------------------------- |
| 1   | Auto-spawn terminal untuk agent | Tetap spawn vs require bind          | **Require bind** jika user punya ≥1 sesi aktif                   |
| 2   | Scrollback storage              | SQLite BLOB vs file                  | **File** per session (hemat DB, mudah tail)                      |
| 3   | Restore PTY process             | Reattach vs respawn                  | **Respawn** — jujur tentang limitation                           |
| 4   | Playbook format                 | YAML vs JSON vs Markdown frontmatter | **YAML** di `.workspace/playbooks/`                              |
| 5   | Prompt validation               | Hard block vs soft warning           | **Soft warning** — user bisa override                            |
| 6   | Relasi Phase 08                 | Terminal output optimizer            | Phase 08 tetap orthogonal — kompresi output model, bukan moat UX |

---

## 10. Kriteria Sukses (Phase 13 Complete)

### Automated

- [ ] `bun run typecheck && bun run test` pass
- [ ] Binding persist: chat session reload mempertahankan `boundTerminalSessionId`
- [ ] Playbook loader rejects files with `password`/`secret` fields
- [ ] Log persister masks secrets (reuse `maskSecrets`)

### Manual validation — skenario moat

**Skenario A — MySQL stay**

1. User buka terminal, login manual `mysql -u root -p` (password di keyboard)
2. Bind terminal di chat bar
3. Prompt: _"tampilkan 5 tabel terbesar"_
4. Agent kirim SQL via `terminal_exec` **tanpa** `mysql -u` dan **tanpa** exit
5. UI pill: `Agent → Terminal #1 (mysql>)`

**Skenario B — Multi-terminal**

1. Terminal #1: shell biasa. Terminal #2: `psql`
2. Bind chat ke Terminal #2
3. Agent tidak menulis ke Terminal #1

**Skenario C — Restart**

1. Login SSH di terminal, jalankan beberapa command
2. Quit app → reopen
3. Restored log visible; respawn → cwd sama; playbook masih terpilih

**Skenario D — Playbook**

1. Pilih playbook `mysql-staging`
2. Prompt singkat: _"audit index pada orders"_
3. Agent tidak improvisasi `find` / login ulang

---

## 11. Relasi dengan Plan Lain

| Dokumen                                       | Relasi                                                                                                       |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `PRD.md` §1.1                                 | Sumber positioning; Phase 13 mengimplementasikan roadmap moat                                                |
| `plans/phase-08-terminal-output-optimizer.md` | Kompresi output terminal ke model — melengkapi, bukan menggantikan M1–M3                                     |
| `plans/phase-12-codebase-structure-audit.md`  | Filesystem audit (`rankFilesBySize`) tetap independen dari terminal state — contoh dual-channel architecture |
| `plans/phase-3b-tool-memory-policy-guards.md` | Policy guards bisa extend untuk playbook-aware terminal rules                                                |

---

## 12. Ringkasan Prioritas

| Prioritas | Item                     | Impact                                                  |
| --------- | ------------------------ | ------------------------------------------------------- |
| **P0**    | M1 Session Binding UX    | Moat langsung terasa — user tahu agent di terminal mana |
| **P1**    | M2 Log Persistence       | Kurangi friction login ulang setelah restart            |
| **P1**    | M3 Interactive Playbooks | Onboarding workflow DB/SSH tanpa prompt panjang         |
| **P2**    | PR-3 tool badges         | Polish — clarity PTY vs filesystem                      |

---

_Last updated: 16 July 2026 — derived from PRD §1.1 positioning notes_
