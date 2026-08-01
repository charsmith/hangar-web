import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { execFile }, execFile }))

const root = path.join('/tmp', `commit-detail-regressions-${process.pid}`)
const sha = 'a'.repeat(40)
function writeManifest(run: string, value: unknown) {
  const dir = path.join(root, 'charter', run)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(value))
}
function queueGit(pathToUse: string) {
  const header = `${sha}\x00Ada\x00ada@example.com\x002024-01-01T00:00:00Z\x00Bob\x00bob@example.com\x00${'2024-01-01T00:00:00Z'}\x00Subject\n`
  const outputs = [header, 'M\t1\t0\tfile.ts\n', 'diff --git a/file.ts b/file.ts\n@@ -1 +1 @@\n-old\n+new\n', '']
  outputs.forEach((output) => execFile.mockImplementationOnce((_command: string, args: string[], _options: unknown, callback: Function) => {
    expect(args).toContain('-C')
    expect(args[args.indexOf('-C') + 1]).toBe(pathToUse)
    callback(null, output, '')
  }))
}

beforeEach(() => {
  vi.resetModules()
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  process.env.AGENT_TEAMS_DIR = root
  process.env.HANGAR_TRUSTED_REPO_ROOTS = root
  execFile.mockReset()
})
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})
async function loadDetails() { return import('@/lib/data/commitDetails') }

describe('commit detail path fallback and provenance regressions', () => {
  it('inspects the selected retained worktree before considering any repository fallback', async () => {
    const retained = path.join(root, 'retained'); const repo = path.join(root, 'repo')
    fs.mkdirSync(retained); fs.mkdirSync(repo)
    writeManifest('retained', { worktrees: [{ worktreePath: retained, repoDir: repo, commits: [{ hash: sha, subject: 'saved' }] }] })
    queueGit(retained)

    const result = await (await loadDetails()).getCommitDetail('charter', 'retained', sha, 0) as Record<string, unknown>
    expect(result).toMatchObject({ state: 'ok', source: 'live', inspectionSource: 'worktree' })
    expect(execFile.mock.calls[0][1]).toContain(retained)
  })

  it('uses legacy path only when worktreePath is absent, never when it is explicitly null or malformed', async () => {
    const legacy = path.join(root, 'legacy'); fs.mkdirSync(legacy)
    writeManifest('legacy', { worktrees: [{ path: legacy, repoDir: path.join(root, 'repo'), commits: [{ hash: sha, subject: 'saved' }] }] })
    queueGit(legacy)
    const legacyResult = await (await loadDetails()).getCommitDetail('charter', 'legacy', sha, 0) as Record<string, unknown>
    expect(legacyResult.inspectionSource).toBe('worktree')

    execFile.mockReset()
    execFile.mockImplementation((_command: string, _args: string[], _options: unknown, callback: Function) => callback(new Error('inspection should not be attempted'), '', ''))
    writeManifest('explicit-null', { worktrees: [{ worktreePath: null, path: legacy, repoDir: legacy, commits: [{ hash: sha, subject: 'saved' }] }] })
    const nullResult = await (await loadDetails()).getCommitDetail('charter', 'explicit-null', sha, 0) as Record<string, unknown>
    expect(nullResult.state).toBe('persisted-only')
    expect(execFile).not.toHaveBeenCalled()
  })

  it('falls back from a removed selected worktree to its selected repoDir', async () => {
    const missing = path.join(root, 'removed-worktree'); const legacy = path.join(root, 'legacy'); const repo = path.join(root, 'selected-repo')
    fs.mkdirSync(legacy); fs.mkdirSync(repo)
    writeManifest('repo-fallback', { worktrees: [{ worktreePath: missing, path: legacy, repoDir: repo, commits: [{ hash: sha, subject: 'saved' }] }] })
    queueGit(repo)

    const result = await (await loadDetails()).getCommitDetail('charter', 'repo-fallback', sha, 0) as Record<string, unknown>
    expect(result).toMatchObject({ state: 'ok', inspectionSource: 'repo' })
    expect(execFile.mock.calls[0][1]).toContain(repo)
    expect(execFile.mock.calls[0][1]).not.toContain(legacy)
  })

  it('uses the target repo only after the selected worktree, legacy path, and selected repoDir are unavailable', async () => {
    const targetRepo = path.join(root, 'target-repo'); fs.mkdirSync(targetRepo)
    writeManifest('target-fallback', { worktrees: [
      { worktreePath: path.join(root, 'removed'), path: path.join(root, 'legacy'), repoDir: path.join(root, 'missing-repo'), commits: [{ hash: sha, subject: 'saved' }] },
      { kind: 'target', repoDir: targetRepo, commits: [] },
    ] })
    queueGit(targetRepo)

    const result = await (await loadDetails()).getCommitDetail('charter', 'target-fallback', sha, 0) as Record<string, unknown>
    expect(result).toMatchObject({ state: 'ok', inspectionSource: 'target-repo' })
    expect(execFile.mock.calls[0][1]).toContain(targetRepo)
  })

  it('returns persisted detail with null path fields and safe diagnostics when no inspection candidate is trusted', async () => {
    writeManifest('persisted-diagnostics', { worktrees: [{ worktreePath: 42, path: '/not-trusted', repoDir: { leaked: '/secret' }, commits: [{ hash: sha, subject: 'saved' }] }] })
    const result = await (await loadDetails()).getCommitDetail('charter', 'persisted-diagnostics', sha, 0) as unknown as Record<string, unknown>
    expect(result).toMatchObject({ state: 'persisted-only', source: 'persisted', inspectionSource: 'persisted' })
    expect(result.path).toBeNull()
    expect(result.worktreePath).toBeNull()
    expect(result.repoDir).toBeNull()
    expect(result.worktreePathDiagnostic).toEqual(expect.any(String))
    expect(JSON.stringify(result)).not.toMatch(/not-trusted|secret|leaked/)
  })

  it('accepts only exact 40- or 64-hex selectors and rejects 41/63 character prefixes', async () => {
    writeManifest('hash-validation', { worktrees: [{ worktreePath: '', commits: [{ hash: sha, subject: 'saved' }] }] })
    const detail = await loadDetails()
    for (const invalid of ['b'.repeat(41), 'c'.repeat(63)]) {
      await expect(detail.getCommitDetail('charter', 'hash-validation', invalid, 0)).rejects.toMatchObject({ code: 'EINVAL' })
    }
    expect(execFile).not.toHaveBeenCalled()
  })
})

describe('private Git wrapper security contract', () => {
  it('uses exact SHA selectors, --end-of-options, --, NUL status/diff-tree output, and shell-free bounded execution', async () => {
    const repo = path.join(root, 'repo'); fs.mkdirSync(repo)
    writeManifest('argv', { worktrees: [{ worktreePath: repo, commits: [{ hash: sha, subject: 'saved' }] }] })
    queueGit(repo)
    await (await loadDetails()).getCommitDetail('charter', 'argv', sha, 0)

    const calls = execFile.mock.calls
    expect(calls).toHaveLength(4)
    for (const [command, args, options] of calls) {
      expect(command).toBe('git')
      expect(options).toMatchObject({ shell: false, timeout: 1500, maxBuffer: 256 * 1024 })
    }
    const selectorCalls = calls.filter((call) => (call[1] as string[]).includes(sha))
    expect(selectorCalls.length).toBeGreaterThan(0)
    for (const [, args] of selectorCalls) {
      expect(args).toContain('--end-of-options')
      expect(args).toContain('--')
      expect(args).toContain(sha)
    }
    const statusArgs = calls.find((call) => call[1].includes('status'))![1] as string[]
    const treeArgs = calls.find((call) => call[1].includes('diff-tree'))![1] as string[]
    expect(statusArgs).toContain('-z')
    expect(statusArgs).toContain('--')
    expect(treeArgs).toContain('-z')
    expect(treeArgs).toContain('--')
  })
})
