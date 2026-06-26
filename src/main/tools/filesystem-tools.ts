import {
  FILESYSTEM_READ_TOOLS,
  FILESYSTEM_READ_EXTRA_TOOLS,
  registerFilesystemReadTools
} from './filesystem-read-tools'
import {
  FILESYSTEM_WRITE_TOOLS,
  FILESYSTEM_WRITE_EXTRA_TOOLS,
  registerFilesystemWriteTools
} from './filesystem-write-tools'
import type { ToolDefinition } from '../providers/types'

export const FILESYSTEM_TOOLS: ToolDefinition[] = [
  ...FILESYSTEM_READ_TOOLS,
  ...FILESYSTEM_WRITE_TOOLS
]

export const EXTRA_TOOLS: ToolDefinition[] = [
  ...FILESYSTEM_READ_EXTRA_TOOLS,
  ...FILESYSTEM_WRITE_EXTRA_TOOLS
]

export function registerFilesystemTools(): void {
  registerFilesystemReadTools()
  registerFilesystemWriteTools()
}
