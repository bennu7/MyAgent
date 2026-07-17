import type { PlaybookDefinition } from '../../../packages/shared/src/types/playbook'

type BuiltinTemplate = Omit<PlaybookDefinition, 'source'>

/**
 * Shipped playbook templates. No credentials — only prompt assumptions + agent SOP.
 */
export const BUILTIN_PLAYBOOKS: BuiltinTemplate[] = [
  {
    id: 'mysql-local',
    label: 'MySQL / MariaDB',
    description: 'Terminal is already inside the MySQL or MariaDB CLI after manual login.',
    expected_prompt_patterns: ['mysql>', 'MariaDB', 'MariaDB ['],
    bound_terminal_hint: true,
    agent_guidance_en: [
      'INTERACTIVE SESSION PLAYBOOK — MySQL/MariaDB:',
      'The active terminal is already inside the MySQL/MariaDB CLI (user logged in manually).',
      'Send SQL statements and CLI meta-commands directly via terminal_exec.',
      'Do NOT run mysql -u, mysql -p, or OS shell commands until the prompt returns to a system shell ($ or %).',
      'Do NOT ask the user for database passwords. Do NOT exit the CLI unless the user explicitly asks.',
      'Schema audit strategy (critical — avoid truncation loops):',
      '1) Prefer SHOW TABLES first, then DESCRIBE one table at a time (or information_schema with LIMIT/WHERE).',
      '2) Never SELECT * from large tables or dump all columns of every table in one query.',
      '3) If a tool result note says output was truncated, do NOT re-run the same wide dump or loop per-table reconstructs.',
      '4) Synthesize from the evidence already returned; only one narrower follow-up query if essential.',
      'For file/code analysis use readFile/listFiles/searchCode — they are independent of the terminal state.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — MySQL/MariaDB:',
      'Terminal aktif sudah berada di dalam CLI MySQL/MariaDB (user login manual).',
      'Kirim statement SQL dan meta-command CLI langsung via terminal_exec.',
      'JANGAN jalankan mysql -u, mysql -p, atau perintah shell OS sampai prompt kembali ke shell sistem ($ atau %).',
      'JANGAN minta password database ke user. JANGAN exit CLI kecuali user meminta secara eksplisit.',
      'Strategi audit schema (penting — hindari loop truncate):',
      '1) Utamakan SHOW TABLES dulu, lalu DESCRIBE satu tabel (atau information_schema dengan LIMIT/WHERE).',
      '2) Jangan SELECT * tabel besar atau dump semua kolom semua tabel dalam satu query.',
      '3) Jika note tool bilang output ter-truncate, JANGAN ulangi dump lebar yang sama atau loop per-tabel.',
      '4) Susun jawaban dari evidence yang sudah ada; maksimal satu query lanjutan yang lebih sempit.',
      'Untuk analisa file/kode gunakan readFile/listFiles/searchCode — independen dari state terminal.'
    ].join('\n'),
    credential_fields: []
  },
  {
    id: 'psql',
    label: 'PostgreSQL (psql)',
    description: 'Terminal is already inside the psql CLI after manual login.',
    expected_prompt_patterns: ['=>', '=#'],
    bound_terminal_hint: true,
    agent_guidance_en: [
      'INTERACTIVE SESSION PLAYBOOK — PostgreSQL (psql):',
      'The active terminal is already inside psql (user logged in manually).',
      'Send SQL and psql backslash commands (e.g. \\dt, \\d) directly via terminal_exec.',
      'Do NOT wrap queries in psql -c, pipes, or shell helpers. Do NOT ask for passwords.',
      'Do NOT exit with \\q unless the user explicitly asks.',
      'Schema audit strategy: prefer \\dt then \\d one_table; use LIMIT/WHERE on catalog queries.',
      'If a tool result was truncated, do NOT loop table-by-table dumps — synthesize from existing evidence.',
      'For file/code analysis use filesystem tools, not the terminal.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — PostgreSQL (psql):',
      'Terminal aktif sudah berada di dalam psql (user login manual).',
      'Kirim SQL dan perintah backslash psql (mis. \\dt, \\d) langsung via terminal_exec.',
      'JANGAN bungkus query dengan psql -c, pipe, atau helper shell. JANGAN minta password.',
      'JANGAN exit dengan \\q kecuali user meminta secara eksplisit.',
      'Strategi audit schema: utamakan \\dt lalu \\d satu_tabel; pakai LIMIT/WHERE pada query katalog.',
      'Jika hasil tool ter-truncate, JANGAN loop dump per-tabel — susun dari evidence yang ada.',
      'Untuk analisa file/kode gunakan tool filesystem, bukan terminal.'
    ].join('\n'),
    credential_fields: []
  },
  {
    id: 'sqlite',
    label: 'SQLite CLI',
    description: 'Terminal is already inside the sqlite3 CLI.',
    expected_prompt_patterns: ['sqlite>'],
    bound_terminal_hint: true,
    agent_guidance_en: [
      'INTERACTIVE SESSION PLAYBOOK — SQLite:',
      'The active terminal is already inside sqlite3.',
      'Send SQL and sqlite meta-commands (e.g. .tables, .schema) via terminal_exec.',
      'Do NOT re-open the database with a new sqlite3 process unless asked.',
      'Do NOT exit with .quit unless the user explicitly asks.',
      'Prefer .tables then .schema one_table; avoid dumping every table after truncation notes.',
      'Never request credentials.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — SQLite:',
      'Terminal aktif sudah berada di dalam sqlite3.',
      'Kirim SQL dan meta-command sqlite (mis. .tables, .schema) via terminal_exec.',
      'JANGAN buka ulang database dengan proses sqlite3 baru kecuali diminta.',
      'JANGAN exit dengan .quit kecuali user meminta secara eksplisit.',
      'Utamakan .tables lalu .schema satu_tabel; jangan dump semua tabel setelah note truncate.',
      'Jangan pernah minta credential.'
    ].join('\n'),
    credential_fields: []
  },
  {
    id: 'ssh-generic',
    label: 'SSH remote shell',
    description: 'Terminal is already on a remote host via SSH after manual login.',
    expected_prompt_patterns: ['@', '~$', '~#', ']#', ']$'],
    bound_terminal_hint: true,
    agent_guidance_en: [
      'INTERACTIVE SESSION PLAYBOOK — SSH remote shell:',
      'The active terminal is already connected to a remote host via SSH (user logged in manually).',
      'Run remote shell commands in place. Do NOT open a new ssh session or ask for SSH passwords/keys.',
      'Do NOT exit the SSH session unless the user explicitly asks.',
      'Prefer native filesystem tools for the LOCAL project; use the terminal only for remote host actions.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — SSH remote shell:',
      'Terminal aktif sudah terhubung ke host remote via SSH (user login manual).',
      'Jalankan perintah shell remote di tempat. JANGAN buka sesi ssh baru atau minta password/key SSH.',
      'JANGAN exit sesi SSH kecuali user meminta secara eksplisit.',
      'Utamakan tool filesystem native untuk project LOKAL; gunakan terminal hanya untuk aksi di host remote.'
    ].join('\n'),
    credential_fields: []
  },
  {
    id: 'plain-shell',
    label: 'Local shell',
    description: 'Normal local shell session; no special interactive CLI.',
    expected_prompt_patterns: ['$', '%', '#'],
    bound_terminal_hint: true,
    agent_guidance_en: [
      'INTERACTIVE SESSION PLAYBOOK — Local shell:',
      'Use the bound terminal for shell work. Prefer native MyAgent tools (readFile, git*, etc.) when they fit.',
      'Do not use terminal_exec for filesystem analysis that native tools already cover.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — Local shell:',
      'Gunakan terminal ter-bind untuk kerja shell. Utamakan tool native MyAgent (readFile, git*, dll.) jika cocok.',
      'Jangan pakai terminal_exec untuk analisa filesystem yang sudah ditangani tool native.'
    ].join('\n'),
    credential_fields: []
  }
]

export function getBuiltinPlaybooks(): PlaybookDefinition[] {
  return BUILTIN_PLAYBOOKS.map((p) => ({ ...p, source: 'builtin' as const }))
}
