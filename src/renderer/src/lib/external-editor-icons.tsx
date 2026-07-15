import { Code2 } from 'lucide-react'

/**
 * Devicon classes verified against devicon@2.x icon packs in this project.
 * Editors without a pack fall back to a neutral Lucide icon.
 */
const EXTERNAL_EDITOR_DEVICON: Partial<Record<string, string>> = {
  code: 'devicon-vscode-plain',
  idea: 'devicon-intellij-plain',
  webstorm: 'devicon-webstorm-plain',
  pycharm: 'devicon-pycharm-plain',
  goland: 'devicon-goland-plain'
}

interface RenderExternalEditorIconInput {
  editorId: string
  className?: string
}

export function renderExternalEditorIcon({
  editorId,
  className = 'size-3 shrink-0'
}: RenderExternalEditorIconInput): React.ReactNode {
  const deviconClass = EXTERNAL_EDITOR_DEVICON[editorId]

  if (deviconClass) {
    return (
      <i
        className={`${deviconClass} colored shrink-0 inline-flex items-center justify-center overflow-hidden ${className}`}
        style={{
          width: '0.75rem',
          height: '0.75rem',
          fontSize: '0.75rem',
          lineHeight: '1',
          verticalAlign: 'middle'
        }}
        aria-hidden="true"
      />
    )
  }

  return <Code2 className={`${className} text-muted-foreground`} aria-hidden="true" />
}
