import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'
import { handleReadFile, handleReadFileLines } from './read/file-reader'
import { handleSearchCode, handleGrepFile } from './read/file-searcher'
import {
  handleListFiles,
  handleGetFileOutline,
  handleGetProjectTree,
  handleRankFilesBySize
} from './read/metadata-reader'

export const FILESYSTEM_READ_TOOLS: ToolDefinition[] = [
  {
    name: 'readFile',
    description:
      'Read the contents of a file from the project. Use this to view source code, configurations, or any text files.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file. Can be absolute or relative to the project root.'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'listFiles',
    description:
      'List one level of files and folders within a directory. Declare whether the result is needed for structural exploration, an existence check, or a follow-up to a prior content search. Do not use search_followup after searchCode already covered the same directory tree.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Path to the directory. Can be absolute or relative to the project root.'
        },
        purpose: {
          type: 'string',
          enum: ['structure', 'existence_check', 'search_followup'],
          description:
            'Reason for listing: structure to inspect directory shape, existence_check to verify a file or folder exists, or search_followup only when checking for additional content-search targets.'
        }
      },
      required: ['directory', 'purpose']
    }
  },
  {
    name: 'searchCode',
    description:
      'Recursively search for a text or regex pattern and return matching file paths. Declare whether the scope is the primary search or an explicit repeated scope requested by the user, and whether file paths alone are sufficient or match context will be needed afterward.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Text or regex pattern to search for.'
        },
        directory: {
          type: 'string',
          description: 'Optional: directory to search in. Default: project root.'
        },
        scopeIntent: {
          type: 'string',
          enum: ['primary', 'user_requested_repeat'],
          description:
            'Use primary for the normal search. Use user_requested_repeat only when the user explicitly asks to search the same pattern again in another scope.'
        },
        resultIntent: {
          type: 'string',
          enum: ['files_only', 'match_context'],
          description:
            'Use files_only when the user only needs matching file names. Use match_context when exact lines or usage details will be needed afterward.'
        }
      },
      required: ['pattern', 'scopeIntent', 'resultIntent']
    }
  },
  {
    name: 'readFileLines',
    description:
      'Read a specific line range from a file. Use after grepFile to inspect a region, or when you only need part of a file — far more token-efficient than readFile (which loads the whole file). Returns each line prefixed with its 1-indexed line number.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file. Can be absolute or relative to the project root.'
        },
        startLine: {
          type: 'number',
          description: '1-indexed start line (default: 1). Values below 1 are clamped to 1.'
        },
        endLine: {
          type: 'number',
          description: '1-indexed end line (default: file end). Values beyond the file are clamped.'
        }
      },
      required: ['path']
    }
  }
]

export const FILESYSTEM_READ_EXTRA_TOOLS: ToolDefinition[] = [
  {
    name: 'grepFile',
    description:
      'Search for a pattern inside a specific file and return matching lines with line numbers. Returns up to 50 matches with context lines — when truncated, totalMatchCount shows the real total. Use this instead of readFile when you only need to find where something occurs, not read the whole file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path to search in.' },
        pattern: { type: 'string', description: 'Text or regex pattern to search for.' },
        context_lines: {
          type: 'number',
          description: 'Number of lines of context to show before/after each match (default: 2).'
        }
      },
      required: ['path', 'pattern']
    }
  },
  {
    name: 'getFileOutline',
    description:
      'Return a structural outline of a source file: top-level functions, classes, interfaces, type aliases, and exports with their line numbers. Use this to understand file structure without reading the entire file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the source file.' }
      },
      required: ['path']
    }
  },
  {
    name: 'getProjectTree',
    description:
      'Return a recursive directory tree of the project or a subdirectory. More useful than listFiles for understanding nested project structure at a glance.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Directory to start from. Defaults to project root.'
        },
        max_depth: {
          type: 'number',
          description: 'Maximum depth to recurse (default: 4, max: 8).'
        },
        include_files: {
          type: 'boolean',
          description: 'Include files in output, not just directories (default: true).'
        }
      },
      required: []
    }
  },
  {
    name: 'rankFilesBySize',
    description:
      'Scan a directory recursively and return the largest source files ranked by line count. Use this first for codebase size audits or refactor planning — one call replaces dozens of getFileOutline calls.',
    parameters: {
      type: 'object',
      properties: {
        directory: {
          type: 'string',
          description: 'Directory to scan. Defaults to project root.'
        },
        extensions: {
          type: 'array',
          items: { type: 'string' },
          description:
            'File extensions to include (e.g. [".ts", ".tsx"]). Defaults to common source extensions.'
        },
        min_lines: {
          type: 'number',
          description: 'Minimum line count to include in results (default: 400).'
        },
        top_n: {
          type: 'number',
          description: 'Maximum number of ranked files to return (default: 20, max: 50).'
        },
        exclude_tests: {
          type: 'boolean',
          description: 'Skip __tests__ folders and *.test.* / *.spec.* files (default: true).'
        },
        include_bytes: {
          type: 'boolean',
          description: 'Include byte size per file (default: true).'
        }
      },
      required: []
    }
  }
]

export function registerFilesystemReadTools(): void {
  const allTools = [...FILESYSTEM_READ_TOOLS, ...FILESYSTEM_READ_EXTRA_TOOLS]
  allTools.forEach((tool) => {
    switch (tool.name) {
      case 'readFile':
        toolRegistry.register(tool, handleReadFile)
        break
      case 'readFileLines':
        toolRegistry.register(tool, handleReadFileLines)
        break
      case 'listFiles':
        toolRegistry.register(tool, handleListFiles)
        break
      case 'searchCode':
        toolRegistry.register(tool, handleSearchCode)
        break
      case 'grepFile':
        toolRegistry.register(tool, handleGrepFile)
        break
      case 'getFileOutline':
        toolRegistry.register(tool, handleGetFileOutline)
        break
      case 'getProjectTree':
        toolRegistry.register(tool, handleGetProjectTree)
        break
      case 'rankFilesBySize':
        toolRegistry.register(tool, handleRankFilesBySize)
        break
    }
  })
}
