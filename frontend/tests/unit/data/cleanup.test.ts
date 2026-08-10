import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initGitRepo, installCatalogFixtures, tempDir } from '../test-fs'

vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string
let hangar: string
let piAgents: string
let runs: string

beforeEach(() => {
  vi.resetModules()
  root = tempDir()
  ;({ hangar, piAgents } = installCatalogFixtures(root))
  runs = path.join(root, 'runs')
  fs.mkdirSync(path.join(runs, 'duplicate', 'one'), { recursive: true })
  fs.writeFileSync(path.join(runs, 'duplicate', 'one/artifact'), 'run')
  initGitRepo(hangar)
  initGitRepo(piAgents)
  process.env.HANGAR_DIR = hangar
  process.env.CHARTERS_DIR = path.join(piAgents, 'charters')
  process.env.AGENTS_DIR = path.join(piAgents, 'agents')
  process.env.PI_AGENTS_REPO_DIR = piAgents
  process.env.AGENT_TEAMS_DIR = runs
})

afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function cleanup() {
  return import('@/lib/data/cleanup') as Promise<Record<string, (...args: unknown[]) => unknown>>
}

function strings(value: unknown): string {
  return JSON.stringify(value)
}

describe('safe source-qualified cleanup planning and execution', () => {
  it('previews the same Hangar .yaml source selected by charter detail', async () => {
    const { getCharterDeletableInfo } = await cleanup()
    const preview = getCharterDeletableInfo('duplicate') as Record<string, unknown>
    expect(preview.charterFile ?? preview.charter).toMatchObject({
      repo: 'hangar',
      path: 'charters/duplicate.yaml',
    })
  })

  it('supports mandatory deletion of a standalone .yml charter', async () => {
    const { getCharterDeletableInfo, executeCleanup } = await cleanup()
    const preview = getCharterDeletableInfo('current-chain') as Record<string, unknown>
    expect(preview.charterFile ?? preview.charter).toMatchObject({
      repo: 'hangar',
      path: 'charters/current-chain.yml',
    })
    const result = executeCleanup('current-chain', {
      deleteAgents: [],
      commitMessage: 'delete current chain',
    }) as Record<string, unknown>
    expect(result.errors ?? []).toEqual([])
    expect(fs.existsSync(path.join(hangar, 'charters/current-chain.yml'))).toBe(false)
  })

  it('treats team members, current-chain members, and legacy steps as references', async () => {
    const { getCharterDeletableInfo } = await cleanup()
    const current = getCharterDeletableInfo('current-chain') as Record<string, unknown>
    const legacy = getCharterDeletableInfo('legacy-chain') as Record<string, unknown>
    expect(strings(current)).toContain('writer')
    expect(strings(legacy)).toContain('legacy')
    expect(strings(current)).not.toContain('system_prompt')
  })

  it('normalizes .md references and uses agent identity rather than display name', async () => {
    const { getCharterDeletableInfo } = await cleanup()
    const preview = getCharterDeletableInfo('current-chain')
    expect(strings(preview)).toContain('writer')
    expect(strings(preview)).not.toContain('display-writer')
  })

  it('keeps duplicate charter basenames source-qualified when deciding sharedness', async () => {
    const { getCharterDeletableInfo } = await cleanup()
    const preview = getCharterDeletableInfo('duplicate')
    expect(strings(preview)).toContain('exclusive')
    expect(strings(preview)).toContain('shared')
  })

  it('returns only safe repo labels and relative paths, never absolute roots', async () => {
    const { getCharterDeletableInfo } = await cleanup()
    const serialized = strings(getCharterDeletableInfo('duplicate'))
    expect(serialized).not.toContain(root)
    expect(serialized).not.toContain('gitRoot')
    expect(serialized).not.toContain('filePath')
    expect(serialized).toContain('charters/duplicate.yaml')
  })

  it('maps agents from a narrow read-only catalog mount to the writable pi_agents repo', async () => {
    fs.writeFileSync(
      path.join(piAgents, 'charters/narrow-only.yaml'),
      'kind: team\nmembers:\n  - agent: narrow-only\n'
    )
    fs.writeFileSync(path.join(piAgents, 'agents/narrow-only.md'), '# Narrow-only agent\n')
    const catalogAgents = path.join(root, 'mounted-agents')
    fs.cpSync(path.join(piAgents, 'agents'), catalogAgents, { recursive: true })
    process.env.AGENTS_DIR = catalogAgents
    const { getCharterDeletableInfo } = await cleanup()
    const preview = getCharterDeletableInfo('narrow-only') as Record<string, unknown>
    expect(preview).toMatchObject({
      exclusiveAgents: [
        {
          name: 'narrow-only',
          file: { repo: 'pi_agents', path: 'agents/narrow-only.md' },
        },
      ],
    })
  })

  it.each(['../duplicate', 'nested/name', '/absolute', '.', ''])(
    'rejects unsafe name %j before mutation',
    async (name) => {
      const before = fs.readFileSync(path.join(hangar, 'charters/duplicate.yaml'), 'utf8')
      const { executeCleanup } = await cleanup()
      expect(() =>
        executeCleanup(name, { deleteAgents: [], commitMessage: 'safe message' })
      ).toThrow()
      expect(fs.readFileSync(path.join(hangar, 'charters/duplicate.yaml'), 'utf8')).toBe(before)
      expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(true)
    }
  )

  it('rejects an escaping symlink without mutating repositories or runs', async () => {
    fs.writeFileSync(path.join(root, 'outside.yaml'), 'kind: team')
    fs.symlinkSync(path.join(root, 'outside.yaml'), path.join(hangar, 'charters/escape.yaml'))
    const { executeCleanup } = await cleanup()
    expect(() => executeCleanup('escape', { deleteAgents: [], commitMessage: 'safe' })).toThrow()
    expect(fs.existsSync(path.join(root, 'outside.yaml'))).toBe(true)
  })

  it('rejects unknown, shared, or no-longer-exclusive agent selections before run deletion', async () => {
    const { executeCleanup } = await cleanup()
    for (const selected of ['unknown', 'shared']) {
      expect(() =>
        executeCleanup('duplicate', { deleteAgents: [selected], commitMessage: 'safe' })
      ).toThrow()
      expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(true)
    }
  })

  it('rejects dirty cleanup targets while preserving index, worktree, and runs', async () => {
    const target = path.join(hangar, 'charters/duplicate.yaml')
    fs.appendFileSync(target, '# caller edit\n')
    const before = execFileSync('git', ['-C', hangar, 'status', '--porcelain=v1']).toString()
    const { executeCleanup } = await cleanup()
    expect(() => executeCleanup('duplicate', { deleteAgents: [], commitMessage: 'safe' })).toThrow()
    expect(execFileSync('git', ['-C', hangar, 'status', '--porcelain=v1']).toString()).toBe(before)
    expect(fs.readFileSync(target, 'utf8')).toContain('caller edit')
    expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(true)
  })

  it('isolates the cleanup commit from unrelated staged and unstaged changes', async () => {
    const staged = path.join(hangar, 'agents/legacy.md')
    const unstaged = path.join(hangar, 'agents/writer.md')
    fs.appendFileSync(staged, 'staged caller change\n')
    execFileSync('git', ['-C', hangar, 'add', 'agents/legacy.md'])
    fs.appendFileSync(unstaged, 'unstaged caller change\n')
    const { executeCleanup } = await cleanup()
    const result = executeCleanup('duplicate', {
      deleteAgents: [],
      commitMessage: 'cleanup only',
    }) as Record<string, unknown>
    expect(result.errors ?? []).toEqual([])
    expect(
      execFileSync('git', ['-C', hangar, 'show', '--name-only', '--format=', 'HEAD'])
        .toString()
        .trim()
    ).toBe('charters/duplicate.yaml')
    const status = execFileSync('git', ['-C', hangar, 'status', '--porcelain=v1']).toString()
    expect(status).toContain('M  agents/legacy.md')
    expect(status).toContain(' M agents/writer.md')
  })

  it('restores only cleanup targets when commit fails and reports rollback status', async () => {
    const target = path.join(hangar, 'charters/duplicate.yaml')
    const unrelated = path.join(hangar, 'agents/legacy.md')
    fs.appendFileSync(unrelated, 'caller staged\n')
    execFileSync('git', ['-C', hangar, 'add', 'agents/legacy.md'])
    const hook = path.join(hangar, '.git/hooks/pre-commit')
    fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const { executeCleanup } = await cleanup()
    const result = executeCleanup('duplicate', {
      deleteAgents: [],
      commitMessage: 'will fail',
    }) as Record<string, unknown>
    expect(result).toMatchObject({
      deletedRuns: false,
      gitResults: [
        expect.objectContaining({ success: false, phase: 'commit', rollbackSucceeded: true }),
      ],
    })
    expect(fs.existsSync(target)).toBe(true)
    expect(execFileSync('git', ['-C', hangar, 'status', '--porcelain=v1']).toString()).toContain(
      'M  agents/legacy.md'
    )
    expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(true)
  })

  it('executes an optional-agent-only repository before the mandatory YAML repository and stops on failure', async () => {
    fs.writeFileSync(
      path.join(hangar, 'charters/cross-repo.yaml'),
      'kind: team\nmembers:\n  - agent: pi-only\n'
    )
    execFileSync('git', ['-C', hangar, 'add', '.'])
    execFileSync('git', ['-C', hangar, 'commit', '-qm', 'cross charter'])
    fs.writeFileSync(path.join(piAgents, 'agents/pi-only.md'), '# pi only\n')
    execFileSync('git', ['-C', piAgents, 'add', '.'])
    execFileSync('git', ['-C', piAgents, 'commit', '-qm', 'pi agent'])
    fs.mkdirSync(path.join(runs, 'cross-repo'), { recursive: true })
    fs.writeFileSync(path.join(piAgents, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', {
      mode: 0o755,
    })
    const { executeCleanup } = await cleanup()
    const result = executeCleanup('cross-repo', {
      deleteAgents: ['pi-only'],
      commitMessage: 'cross cleanup',
    }) as Record<string, unknown>
    expect(result).toMatchObject({
      deletedRuns: false,
      gitResults: [expect.objectContaining({ repo: 'pi_agents', success: false })],
    })
    expect(fs.existsSync(path.join(hangar, 'charters/cross-repo.yaml'))).toBe(true)
    expect(fs.existsSync(path.join(runs, 'cross-repo'))).toBe(true)
  })

  it('reports partial completion when optional agent commits but mandatory YAML commit fails', async () => {
    fs.writeFileSync(
      path.join(hangar, 'charters/cross-repo.yaml'),
      'kind: team\nmembers:\n  - agent: pi-only\n'
    )
    execFileSync('git', ['-C', hangar, 'add', '.'])
    execFileSync('git', ['-C', hangar, 'commit', '-qm', 'cross charter'])
    fs.writeFileSync(path.join(piAgents, 'agents/pi-only.md'), '# pi only\n')
    execFileSync('git', ['-C', piAgents, 'add', '.'])
    execFileSync('git', ['-C', piAgents, 'commit', '-qm', 'pi agent'])
    fs.mkdirSync(path.join(runs, 'cross-repo'), { recursive: true })
    fs.writeFileSync(path.join(hangar, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', {
      mode: 0o755,
    })
    const { executeCleanup } = await cleanup()
    const result = executeCleanup('cross-repo', {
      deleteAgents: ['pi-only'],
      commitMessage: 'cross cleanup',
    }) as Record<string, unknown>
    expect(result).toMatchObject({
      deletedRuns: false,
      partial: true,
      gitResults: [
        expect.objectContaining({ repo: 'pi_agents', success: true }),
        expect.objectContaining({ repo: 'hangar', success: false, phase: 'commit' }),
      ],
    })
    expect(fs.existsSync(path.join(piAgents, 'agents/pi-only.md'))).toBe(false)
    expect(fs.existsSync(path.join(hangar, 'charters/cross-repo.yaml'))).toBe(true)
    expect(fs.existsSync(path.join(runs, 'cross-repo'))).toBe(true)
  })

  it('reports rollback failure without resetting an unrelated working file', async () => {
    const unrelated = path.join(hangar, 'agents/writer.md')
    fs.appendFileSync(unrelated, 'caller bytes\n')
    const hook = path.join(hangar, '.git/hooks/pre-commit')
    fs.writeFileSync(hook, '#!/bin/sh\nrm -rf .git/objects\nexit 1\n', { mode: 0o755 })
    const { executeCleanup } = await cleanup()
    const result = executeCleanup('duplicate', {
      deleteAgents: [],
      commitMessage: 'force rollback failure',
    }) as Record<string, unknown>
    expect(result).toMatchObject({
      deletedRuns: false,
      gitResults: [expect.objectContaining({ phase: 'commit', rollbackSucceeded: false })],
    })
    expect(fs.readFileSync(unrelated, 'utf8')).toContain('caller bytes')
    expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(true)
  })

  it('requires preview-driven retry after a partial cross-repository cleanup', async () => {
    fs.writeFileSync(
      path.join(hangar, 'charters/retry.yaml'),
      'kind: team\nmembers:\n  - agent: retry-agent\n'
    )
    execFileSync('git', ['-C', hangar, 'add', '.'])
    execFileSync('git', ['-C', hangar, 'commit', '-qm', 'retry charter'])
    fs.writeFileSync(path.join(piAgents, 'agents/retry-agent.md'), '# retry agent\n')
    execFileSync('git', ['-C', piAgents, 'add', '.'])
    execFileSync('git', ['-C', piAgents, 'commit', '-qm', 'retry agent'])
    fs.mkdirSync(path.join(runs, 'retry'), { recursive: true })
    const hook = path.join(hangar, '.git/hooks/pre-commit')
    fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 })
    const { executeCleanup } = await cleanup()
    executeCleanup('retry', { deleteAgents: ['retry-agent'], commitMessage: 'partial' })
    expect(() =>
      executeCleanup('retry', { deleteAgents: ['retry-agent'], commitMessage: 'stale replay' })
    ).toThrow()
    fs.rmSync(hook)
    const fresh = executeCleanup('retry', {
      deleteAgents: [],
      commitMessage: 'fresh retry',
    }) as Record<string, unknown>
    expect(fresh).toMatchObject({ deletedRuns: true, errors: [] })
    expect(fs.existsSync(path.join(hangar, 'charters/retry.yaml'))).toBe(false)
  })

  it('treats dash-prefixed paths and hostile-looking commit messages as literal arguments', async () => {
    fs.writeFileSync(path.join(hangar, 'charters/-dash.yaml'), 'kind: team\nmembers: []\n')
    execFileSync('git', ['-C', hangar, 'add', '.'])
    execFileSync('git', ['-C', hangar, 'commit', '-qm', 'dash fixture'])
    const { executeCleanup } = await cleanup()
    const message = `literal $(touch ${root}/SHOULD_NOT_EXIST); "quoted"`
    const result = executeCleanup('-dash', { deleteAgents: [], commitMessage: message }) as Record<
      string,
      unknown
    >
    expect(result).toMatchObject({ errors: [] })
    expect(execFileSync('git', ['-C', hangar, 'log', '-1', '--format=%s']).toString().trim()).toBe(
      message
    )
    expect(fs.existsSync(path.join(root, 'SHOULD_NOT_EXIST'))).toBe(false)
  })

  it('deletes run artifacts only after every required git commit succeeds', async () => {
    const { executeCleanup } = await cleanup()
    const result = executeCleanup('duplicate', {
      deleteAgents: [],
      commitMessage: 'delete duplicate',
    }) as Record<string, unknown>
    expect(result.errors ?? []).toEqual([])
    expect(fs.existsSync(path.join(hangar, 'charters/duplicate.yaml'))).toBe(false)
    expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(false)
  })

  it.each([
    null,
    { deleteAgents: 'not-array', commitMessage: 'safe' },
    { deleteAgents: [], commitMessage: '' },
    { deleteAgents: [], commitMessage: ' '.repeat(3) },
    { deleteAgents: [], commitMessage: 'x'.repeat(501) },
  ])('rejects malformed cleanup options %j before mutation', async (options) => {
    const { executeCleanup } = await cleanup()
    expect(() => executeCleanup('duplicate', options as never)).toThrow()
    expect(fs.existsSync(path.join(hangar, 'charters/duplicate.yaml'))).toBe(true)
  })

  it('reports unavailable configured repositories and missing targets without mutating runs', async () => {
    delete process.env.PI_AGENTS_REPO_DIR
    const { executeCleanup, getCharterDeletableInfo } = await cleanup()
    expect(() => getCharterDeletableInfo('current-chain')).not.toThrow()
    expect(() => executeCleanup('current-chain', { deleteAgents: [], commitMessage: 'safe' })).not.toThrow()
    process.env.HANGAR_DIR = path.join(root, 'missing-hangar')
    expect(() => executeCleanup('duplicate', { deleteAgents: [], commitMessage: 'safe' })).toThrow()
    expect(fs.existsSync(path.join(runs, 'duplicate'))).toBe(true)
  })

  it('rejects missing charters, non-string agents, and stale selections', async () => {
    const { executeCleanup, getCharterDeletableInfo } = await cleanup()
    expect(() => getCharterDeletableInfo('missing')).toThrow()
    expect(() => executeCleanup('duplicate', { deleteAgents: [1] as never, commitMessage: 'safe' })).toThrow()
    expect(() => executeCleanup('duplicate', { deleteAgents: ['exclusive', 'exclusive'], commitMessage: 'safe' })).toThrow()
  })

  it('rejects unsafe and missing agent targets during preview', async () => {
    fs.writeFileSync(path.join(hangar, 'charters/unsafe-agent.yaml'), 'kind: team\nmembers:\n  - agent: missing-agent\n')
    const { getCharterDeletableInfo } = await cleanup()
    const preview = getCharterDeletableInfo('unsafe-agent') as Record<string, unknown>
    expect(preview.exclusiveAgents).toEqual([])
  })

  it('rejects a run artifact that is a file or symlink instead of a directory', async () => {
    const fileRuns = path.join(root, 'file-runs')
    fs.mkdirSync(fileRuns)
    process.env.AGENT_TEAMS_DIR = fileRuns
    fs.writeFileSync(path.join(fileRuns, 'duplicate'), 'not-a-directory')
    const { executeCleanup } = await cleanup()
    const fileResult = executeCleanup('duplicate', { deleteAgents: [], commitMessage: 'safe' }) as Record<string, unknown>
    expect(fileResult.success).toBe(false)

  })
})
