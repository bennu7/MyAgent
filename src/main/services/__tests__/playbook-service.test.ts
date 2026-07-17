import { describe, it, expect } from 'vitest'
import { parseYamlPlaybook, parseJsonPlaybook, buildPlaybookGuidanceBlock } from '../playbook-parse'
import { getBuiltinPlaybooks } from '../playbook-builtins'

describe('playbook-parse (credential firewall)', () => {
  it('ships built-in playbooks without credentials', () => {
    const builtins = getBuiltinPlaybooks()
    expect(builtins.length).toBeGreaterThanOrEqual(3)
    for (const p of builtins) {
      expect(p.credential_fields ?? []).toEqual([])
      expect(p.agent_guidance_en.length).toBeGreaterThan(10)
      expect(p.id).toBeTruthy()
    }
  })

  it('rejects yaml with password key', () => {
    expect(() =>
      parseYamlPlaybook(
        ['id: bad', 'label: Bad', 'password: s3cret', 'agent_guidance_en: hi'].join('\n'),
        'bad.yaml'
      )
    ).toThrow(/forbidden key|secret|credential/i)
  })

  it('rejects non-empty credential_fields', () => {
    expect(() =>
      parseJsonPlaybook(
        JSON.stringify({
          id: 'bad2',
          label: 'Bad2',
          agent_guidance_en: 'hi',
          credential_fields: ['password']
        }),
        'bad2.json'
      )
    ).toThrow(/credential_fields/)
  })

  it('rejects inline secret assignment', () => {
    expect(() =>
      parseYamlPlaybook(
        ['id: bad3', 'label: Bad3', 'agent_guidance_en: |', '  password: hunter2'].join('\n'),
        'bad3.yaml'
      )
    ).toThrow(/secret|credential/i)
  })

  it('parses a valid custom yaml playbook', () => {
    const pb = parseYamlPlaybook(
      [
        'id: my-mysql',
        'label: My MySQL',
        'description: test',
        'expected_prompt_patterns:',
        "  - 'mysql>'",
        'bound_terminal_hint: true',
        'agent_guidance_en: |',
        '  Send SQL only.',
        'agent_guidance_id: |',
        '  Kirim SQL saja.',
        'credential_fields: []'
      ].join('\n'),
      'my-mysql.yaml'
    )
    expect(pb.id).toBe('my-mysql')
    expect(pb.expected_prompt_patterns).toContain('mysql>')
    expect(pb.agent_guidance_en).toContain('Send SQL')
    expect(pb.credential_fields).toEqual([])
  })

  it('builds guidance block', () => {
    const builtins = getBuiltinPlaybooks()
    const block = buildPlaybookGuidanceBlock(builtins[0], true)
    expect(block).toContain(builtins[0].label)
    expect(block).toContain(builtins[0].agent_guidance_en.slice(0, 20))
  })
})
