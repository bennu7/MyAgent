import React from 'react'
import { File, Folder } from 'lucide-react'

const MENTION_REGEX = /@\[([^\]]+)\]/g

/**
 * Determines whether a mention path refers to a folder.
 *
 * Heuristic: paths ending with `/` are folders. Paths without any `.` segment
 * in the basename are also treated as folders (e.g. "src", "components").
 * Known extensionless files (Makefile, Dockerfile, etc.) are explicitly
 * recognised as files.
 */
const KNOWN_EXTENSIONLESS_FILES = new Set([
  'Makefile',
  'Dockerfile',
  'Containerfile',
  'LICENSE',
  'LICENCE',
  'README',
  'CONTRIBUTING',
  'CHANGELOG',
  'Procfile',
  'Gemfile',
  'Rakefile',
  'Vagrantfile',
  'CMakeLists.txt',
  'Jenkinsfile',
  '.gitignore',
  '.dockerignore',
  '.eslintrc',
  '.prettierrc',
  '.editorconfig',
  '.babelrc',
  '.env'
])

export function isMentionFolder(path: string): boolean {
  if (path.endsWith('/')) return true
  const basename = path.split(/[/\\]/).pop() || path
  if (basename.includes('.')) return false
  // Check against known extensionless files
  if (KNOWN_EXTENSIONLESS_FILES.has(basename)) return false
  return true
}

/**
 * Renders text with mentions replaced by stylized inline badges (with file/folder icons).
 * The resulting nodes have the EXACT same character representation width layout to prevent cursor misalignment.
 */
export function renderMentionHighlightOverlayText(text: string): React.ReactNode {
  const regex = new RegExp(MENTION_REGEX.source, 'g')
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match

  while ((match = regex.exec(text)) !== null) {
    const matchIndex = match.index
    const path = match[1]

    if (matchIndex > lastIndex) {
      parts.push(text.substring(lastIndex, matchIndex))
    }

    const isFolder = isMentionFolder(path)

    parts.push(
      <span
        key={matchIndex}
        className="bg-accent/15 rounded text-foreground inline-flex items-center font-inherit select-none align-baseline"
      >
        <span className="relative inline-flex items-center pointer-events-none">
          <span className="opacity-0">@[</span>
          <span className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center pointer-events-none">
            {isFolder ? (
              <Folder className="w-3.5 h-3.5 text-accent" />
            ) : (
              <File className="w-3.5 h-3.5 text-muted-foreground" />
            )}
          </span>
        </span>
        <span>{path}</span>
        <span className="opacity-0">]</span>
      </span>
    )

    lastIndex = regex.lastIndex
  }

  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex))
  }

  return parts.length > 0 ? <React.Fragment>{parts}</React.Fragment> : text
}
