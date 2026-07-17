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
      'For file/code analysis use readFile/listFiles/searchCode — they are independent of the terminal state.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — MySQL/MariaDB:',
      'Terminal aktif sudah berada di dalam CLI MySQL/MariaDB (user login manual).',
      'Kirim statement SQL dan meta-command CLI langsung via terminal_exec.',
      'JANGAN jalankan mysql -u, mysql -p, atau perintah shell OS sampai prompt kembali ke shell sistem ($ atau %).',
      'JANGAN minta password database ke user. JANGAN exit CLI kecuali user meminta secara eksplisit.',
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
      'For file/code analysis use filesystem tools, not the terminal.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — PostgreSQL (psql):',
      'Terminal aktif sudah berada di dalam psql (user login manual).',
      'Kirim SQL dan perintah backslash psql (mis. \\dt, \\d) langsung via terminal_exec.',
      'JANGAN bungkus query dengan psql -c, pipe, atau helper shell. JANGAN minta password.',
      'JANGAN exit dengan \\q kecuali user meminta secara eksplisit.',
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
      'Never request credentials.'
    ].join('\n'),
    agent_guidance_id: [
      'PLAYBOOK SESI INTERAKTIF — SQLite:',
      'Terminal aktif sudah berada di dalam sqlite3.',
      'Kirim SQL dan meta-command sqlite (mis. .tables, .schema) via terminal_exec.',
      'JANGAN buka ulang database dengan proses sqlite3 baru kecuali diminta.',
      'JANGAN exit dengan .quit kecuali user meminta secara eksplisit.',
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
