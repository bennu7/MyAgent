import type { ToolDefinition } from '../../providers/types'

export const TERMINAL_TOOLS: ToolDefinition[] = [
  {
    name: 'terminal_list_sessions',
    description:
      'Retrieve a list of all active terminal sessions for the current project, including their titles and output snippets.',
    parameters: {
      type: 'object',
      properties: {}
    }
  },
  {
    name: 'terminal_exec',
    description:
      'Execute a command or query inside the active project terminal (e.g. shell commands or SQL/backslash commands if currently inside a database CLI like psql). It automatically appends Enter and waits for the command to finish.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description:
            'The command or SQL query to execute (e.g. "ls -la" or "SELECT * FROM users;").'
        },
        timeout: {
          type: 'number',
          description:
            'Execution timeout limit in milliseconds. Default varies by command category: 10s for fast commands (ls, git status), 5m for package installations, 60s for standard commands. Set to 1000-2000 ms if starting an interactive command that requires immediate manual user input (like typing a password, e.g. "mysql -u root -p" or "sudo") so the tool returns control to the user immediately.'
        },
        sessionId: {
          type: 'string',
          description:
            'ID of the active terminal session to execute the command. If empty, the first active terminal will be used.'
        }
      },
      required: ['command']
    }
  },
  {
    name: 'terminal_read_output',
    description:
      'Read latest output from a previously-started long-running/background terminal process. Do not call this immediately after terminal_exec because terminal_exec already returns command output and prompt state.',
    parameters: {
      type: 'object',
      properties: {
        lines: {
          type: 'number',
          description: 'Number of recent output lines to read. Default: 100.'
        },
        sessionId: {
          type: 'string',
          description:
            'ID of the active terminal session to read the output from. If empty, the first active terminal will be used.'
        }
      }
    }
  },
  {
    name: 'terminal_send_input',
    description:
      'Send raw keypresses or control characters to the running terminal stdin (e.g. writing "y" for confirmations, or "\\u0003" for Ctrl+C). Do NOT use this to execute standard commands or SQL queries; use terminal_exec instead, as terminal_send_input does not automatically submit/append newlines.',
    parameters: {
      type: 'object',
      properties: {
        input: {
          type: 'string',
          description: 'Raw character input (e.g. "y", "\\u0003", "\\u0004").'
        },
        sessionId: {
          type: 'string',
          description:
            'ID of the active terminal session to send input to. If empty, the first active terminal will be used.'
        }
      },
      required: ['input']
    }
  },
  {
    name: 'terminal_read_session_history',
    description:
      'Read terminal command execution history for the current project from the database and local logs.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Filter by terminal session ID.'
        },
        commandId: {
          type: 'string',
          description: 'Filter by a specific command ID.'
        },
        query: {
          type: 'string',
          description: 'Search text within executed commands.'
        },
        tailLines: {
          type: 'number',
          description: 'Retrieve the last N lines of the command log output.'
        },
        limit: {
          type: 'number',
          description: 'Limit the number of command history rows returned. Default: 20.'
        }
      }
    }
  }
]
