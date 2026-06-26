import type { ToolDefinition } from '../providers/types'
import { toolRegistry } from './tool-registry'
import { handleCreateFile, handleCreateFiles } from './write/file-creator'
import { handleEditFile, handlePatchFile } from './write/file-modifier'
import {
  handleMoveFile,
  handleCreateFolder,
  handleCreateFolders,
  handleDeleteFolder,
  handleDeleteFile
} from './write/file-structure-mutator'

export const FILESYSTEM_WRITE_TOOLS: ToolDefinition[] = [
  {
    name: 'createFile',
    description:
      'Create a file only when the target path does not exist. Check existence through prior discovery/listing first. If the file already exists, use editFile for a full rewrite or patchFile for a targeted change; do not spend a write attempt on createFile.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Path to a new, non-existing file. Can be absolute or relative to the project root.'
        },
        content: {
          type: 'string',
          description: 'Initial text content of the file.'
        }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'editFile',
    description:
      'Overwrite the full contents of an existing file. Prefer this over createFile when discovery or a prior read confirms the path already exists. Use patchFile instead when only a targeted section needs to change.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the existing file. Can be absolute or relative to the project root.'
        },
        content: {
          type: 'string',
          description: 'The new full content to write to the file.'
        }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'patchFile',
    description:
      'Apply a targeted patch to an existing file without reading or rewriting the whole file. Supports two operations:\n- "str_replace": replace an occurrence of old_str with new_str. Use this for precise edits when you know the exact text to replace.\n- "insert_after": insert new content immediately after an occurrence of anchor_str.\nWhen old_str/anchor_str matches multiple locations, set `occurrence` (1-indexed) to target a specific one. Prefer patchFile over editFile for small, targeted changes to large files.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Path to the file. Can be absolute or relative to the project root.'
        },
        operation: {
          type: 'string',
          enum: ['str_replace', 'insert_after'],
          description: 'The patch operation to perform.'
        },
        old_str: {
          type: 'string',
          description: 'Required for str_replace: the exact string to find and replace.'
        },
        new_str: {
          type: 'string',
          description:
            'Required for str_replace: the replacement string. Use empty string "" to delete old_str.'
        },
        anchor_str: {
          type: 'string',
          description: 'Required for insert_after: the exact string to insert content after.'
        },
        content: {
          type: 'string',
          description: 'Required for insert_after: the content to insert after anchor_str.'
        },
        occurrence: {
          type: 'number',
          description:
            '1-indexed match to target when old_str/anchor_str is not unique (default: 1). Lets you patch a specific occurrence without making the search string more specific.'
        }
      },
      required: ['path', 'operation']
    }
  }
]

export const FILESYSTEM_WRITE_EXTRA_TOOLS: ToolDefinition[] = [
  {
    name: 'moveFile',
    description: 'Move or rename a file or directory within the project.',
    parameters: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Current path of the file/directory.' },
        destination: { type: 'string', description: 'New path for the file/directory.' }
      },
      required: ['source', 'destination']
    }
  },
  {
    name: 'createFolder',
    description:
      'Create a folder within the project. Use this instead of terminal_exec mkdir. Existing folders are treated as success with changed=false.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Folder path to create.' },
        recursive: {
          type: 'boolean',
          description: 'Create parent folders as needed (default: true).'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'createFolders',
    description:
      'Create multiple folders within the project in one tool call. Prefer this for scaffolding project structures instead of calling createFolder repeatedly.',
    parameters: {
      type: 'object',
      properties: {
        folders: {
          type: 'array',
          description: 'Folders to create.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Folder path to create.' },
              recursive: {
                type: 'boolean',
                description: 'Create parent folders as needed (default: true).'
              }
            },
            required: ['path']
          }
        }
      },
      required: ['folders']
    }
  },
  {
    name: 'createFiles',
    description:
      'Create multiple files within the project in one tool call. Prefer this for greenfield scaffolding instead of many one-file createFile calls. Each item is written atomically and reports its own result.',
    parameters: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          description: 'Files to create.',
          items: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'New file path.' },
              content: { type: 'string', description: 'Initial text content.' }
            },
            required: ['path', 'content']
          }
        }
      },
      required: ['files']
    }
  },
  {
    name: 'deleteFolder',
    description:
      'Delete a folder within the project. Empty folders can be deleted by default. Non-empty folders require recursive=true and explicit delete approval.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Folder path to delete.' },
        recursive: {
          type: 'boolean',
          description: 'Delete folder contents recursively. Default false.'
        }
      },
      required: ['path']
    }
  },
  {
    name: 'deleteFile',
    description:
      'Delete a file or empty directory from the project. For non-empty directories, use deleteFolder with recursive=true instead of terminal_exec.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path to the file or empty directory to delete.' }
      },
      required: ['path']
    }
  }
]

export function registerFilesystemWriteTools(): void {
  const allTools = [...FILESYSTEM_WRITE_TOOLS, ...FILESYSTEM_WRITE_EXTRA_TOOLS]
  allTools.forEach((tool) => {
    switch (tool.name) {
      case 'createFile':
        toolRegistry.register(tool, handleCreateFile)
        break
      case 'editFile':
        toolRegistry.register(tool, handleEditFile)
        break
      case 'patchFile':
        toolRegistry.register(tool, handlePatchFile)
        break
      case 'moveFile':
        toolRegistry.register(tool, handleMoveFile)
        break
      case 'createFolder':
        toolRegistry.register(tool, handleCreateFolder)
        break
      case 'createFolders':
        toolRegistry.register(tool, handleCreateFolders)
        break
      case 'createFiles':
        toolRegistry.register(tool, handleCreateFiles)
        break
      case 'deleteFolder':
        toolRegistry.register(tool, handleDeleteFolder)
        break
      case 'deleteFile':
        toolRegistry.register(tool, handleDeleteFile)
        break
    }
  })
}
