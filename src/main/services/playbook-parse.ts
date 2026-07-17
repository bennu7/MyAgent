import type { PlaybookDefinition } from '../../../packages/shared/src/types/playbook'

/** Keys that must never appear in a playbook (credential firewall). */
const FORBIDDEN_KEY_PATTERN =
  /^(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|credential|credentials|ssh[_-]?key|token)$/i

/**
 * Validates and normalizes a playbook object. Throws if credentials are present.
 */
export function normalizePlaybookObject(
  data: Record<string, unknown>,
  file: string
): Omit<PlaybookDefinition, 'source'> {
  for (const key of Object.keys(data)) {
    if (FORBIDDEN_KEY_PATTERN.test(key)) {
      throw new Error(
        `Playbook "${file}" contains forbidden key "${key}". Credentials must never be stored in playbooks.`
      )
    }
  }

  const credFields = data.credential_fields
  if (Array.isArray(credFields) && credFields.length > 0) {
    throw new Error(
      `Playbook "${file}" has non-empty credential_fields. Credentials are forbidden — leave this empty.`
    )
  }

  const id = String(data.id ?? '').trim()
  const label = String(data.label ?? '').trim()
  if (!id || !label) {
    throw new Error(`Playbook "${file}" requires non-empty id and label`)
  }

  const patterns = Array.isArray(data.expected_prompt_patterns)
    ? data.expected_prompt_patterns.map((p) => String(p)).filter(Boolean)
    : []

  const guidanceEn = String(data.agent_guidance_en ?? '').trim()
  const guidanceId = String(data.agent_guidance_id ?? '').trim()
  if (!guidanceEn && !guidanceId) {
    throw new Error(`Playbook "${file}" requires agent_guidance_en and/or agent_guidance_id`)
  }

  return {
    id,
    label,
    description: data.description ? String(data.description) : undefined,
    expected_prompt_patterns: patterns,
    bound_terminal_hint: data.bound_terminal_hint !== false,
    agent_guidance_en: guidanceEn || guidanceId,
    agent_guidance_id: guidanceId || guidanceEn,
    credential_fields: []
  }
}

export function assertNoCredentialLeaks(raw: string, file: string): void {
  const secretAssign =
    /(password|passwd|api[_-]?key|private[_-]?key|access[_-]?token)\s*[:=]\s*['"]?[^\s'"]{4,}/i
  if (secretAssign.test(raw)) {
    throw new Error(
      `Playbook "${file}" appears to embed a secret value. Remove all credentials from playbook files.`
    )
  }
}

export function parseJsonPlaybook(raw: string, file: string): Omit<PlaybookDefinition, 'source'> {
  assertNoCredentialLeaks(raw, file)
  const data = JSON.parse(raw) as Record<string, unknown>
  return normalizePlaybookObject(data, file)
}

/**
 * Minimal YAML subset parser for playbook files (no external dependency).
 */
export function parseYamlPlaybook(raw: string, file: string): Omit<PlaybookDefinition, 'source'> {
  assertNoCredentialLeaks(raw, file)
  const data = parseSimpleYaml(raw)
  return normalizePlaybookObject(data, file)
}

export function buildPlaybookGuidanceBlock(
  playbook: PlaybookDefinition,
  useEnglish: boolean
): string {
  const body = useEnglish ? playbook.agent_guidance_en : playbook.agent_guidance_id
  const header = useEnglish
    ? `## Active interactive playbook: ${playbook.label} (\`${playbook.id}\`)`
    : `## Playbook sesi interaktif aktif: ${playbook.label} (\`${playbook.id}\`)`
  return `\n${header}\n${body}\n`
}

function parseSimpleYaml(raw: string): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) {
      i++
      continue
    }

    const keyMatch = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/)
    if (!keyMatch) {
      i++
      continue
    }

    const key = keyMatch[1]
    let value = keyMatch[2].trim()

    if (value === '|' || value === '>') {
      const block: string[] = []
      i++
      while (i < lines.length) {
        const bl = lines[i]
        if (bl.length > 0 && !/^\s/.test(bl) && !bl.trim().startsWith('#')) break
        if (bl.trim().startsWith('#') && !/^\s+/.test(bl)) {
          i++
          continue
        }
        block.push(bl.replace(/^\s{2}/, ''))
        i++
      }
      while (block.length && block[block.length - 1].trim() === '') block.pop()
      result[key] = block.join('\n')
      continue
    }

    if (value === '' || value === '[]') {
      if (value === '[]') {
        result[key] = []
        i++
        continue
      }
      const list: string[] = []
      let j = i + 1
      while (j < lines.length) {
        const ll = lines[j]
        const item = ll.match(/^\s+-\s+(.*)$/)
        if (!item) break
        list.push(unquote(item[1].trim()))
        j++
      }
      if (list.length > 0) {
        result[key] = list
        i = j
        continue
      }
      result[key] = ''
      i++
      continue
    }

    if (value === 'true' || value === 'false') {
      result[key] = value === 'true'
    } else {
      result[key] = unquote(value)
    }
    i++
  }

  return result
}

function unquote(s: string): string {
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1)
  }
  return s
}
