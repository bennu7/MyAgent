import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { writeFileSync, mkdirSync, rmSync, existsSync } from 'fs'
import { join, resolve } from 'path'
import { parseGitignore, isIgnored } from '../workspace-ipc'

describe('Workspace IPC Gitignore & Filtering Logic', () => {
  const testRoot = resolve(__dirname, 'temp-workspace-test')

  beforeEach(() => {
    if (existsSync(testRoot)) {
      rmSync(testRoot, { recursive: true, force: true })
    }
    mkdirSync(testRoot, { recursive: true })
  })

  afterEach(() => {
    if (existsSync(testRoot)) {
      rmSync(testRoot, { recursive: true, force: true })
    }
  })

  describe('parseGitignore', () => {
    it('should return empty rules if .gitignore does not exist', async () => {
      const rules = await parseGitignore(testRoot)
      expect(rules).toEqual([])
    })

    it('should parse simple ignore rules correctly', async () => {
      writeFileSync(
        join(testRoot, '.gitignore'),
        `
        # Comments should be ignored
        node_modules
        dist/
        .env
        !.env.example
        `
      )

      const rules = await parseGitignore(testRoot)
      expect(rules.length).toBe(4)

      // Test node_modules
      expect(rules[0]).toMatchObject({
        isNegated: false,
        dirOnly: false
      })

      // Test dist/
      expect(rules[1]).toMatchObject({
        isNegated: false,
        dirOnly: true
      })

      // Test .env
      expect(rules[2]).toMatchObject({
        isNegated: false,
        dirOnly: false
      })

      // Test !.env.example
      expect(rules[3]).toMatchObject({
        isNegated: true,
        dirOnly: false
      })
    })
  })

  describe('isIgnored', () => {
    it('should correctly filter based on parsed rules', async () => {
      writeFileSync(
        join(testRoot, '.gitignore'),
        `
        node_modules
        dist/
        .env
        !.env.example
        /bin
        *.log
        scratch/*
        !scratch/important.log
        `
      )

      const rules = await parseGitignore(testRoot)

      // node_modules (any level)
      expect(isIgnored('node_modules', true, rules)).toBe(true)
      expect(isIgnored('node_modules', false, rules)).toBe(true)
      expect(isIgnored('src/node_modules', true, rules)).toBe(true)
      expect(isIgnored('src/node_modules/lodash', false, rules)).toBe(true)

      // dist/ (dir only)
      expect(isIgnored('dist', true, rules)).toBe(true)
      expect(isIgnored('dist', false, rules)).toBe(false) // file named 'dist' is not ignored since rule is dirOnly
      expect(isIgnored('src/dist', true, rules)).toBe(true)

      // .env and !.env.example
      expect(isIgnored('.env', false, rules)).toBe(true)
      expect(isIgnored('.env.example', false, rules)).toBe(false)
      expect(isIgnored('src/.env', false, rules)).toBe(true)

      // /bin (root level only)
      expect(isIgnored('bin', true, rules)).toBe(true)
      expect(isIgnored('src/bin', true, rules)).toBe(false) // root level rule /bin shouldn't match nested src/bin

      // *.log (wildcard)
      expect(isIgnored('error.log', false, rules)).toBe(true)
      expect(isIgnored('src/app.log', false, rules)).toBe(true)

      // scratch/* and !scratch/important.log
      expect(isIgnored('scratch/file.txt', false, rules)).toBe(true)
      expect(isIgnored('scratch/important.log', false, rules)).toBe(false)
    })
  })
})
