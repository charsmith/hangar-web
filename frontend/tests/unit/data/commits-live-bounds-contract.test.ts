import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { execFile }, execFile }))

const root = path.join('/tmp', `commits-live-contract-${process.pid}`)
const sha = 'a'.repeat(40)
const originalEnv = { ...process.env }
function writeManifest(run: string, value: unknown) {
  const dir = path.join(root, 'charter', run)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(value))
}
function queueGit(outputs: string[]) {
  outputs.forEach((output) => execFile.mockImplementationOnce((_command: string, _args: string[], _options: unknown, callback: Function) => callback(null, output, '')))
}
beforeEach(() => {
  vi.resetModules(); execFile.mockReset(); fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true })
  process.env.AGENT_TEAMS_DIR = root; process.env.HANGAR_TRUSTED_REPO_ROOTS = root
  execFile.mockImplementation((_command: string, _args: string[], _options: unknown, callback: Function) => callback(new Error('unexpected Git invocation'), '', ''))
})
afterEach(() => { process.env = { ...originalEnv }; fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })
async function load() { return import('@/lib/data/commits') }

describe('trusted live commit enumeration contract', () => {
  it('enumerates a validated base..HEAD range only in a trusted live worktree with fixed shell-free bounded arguments', async () => {
    const wt = path.join(root, 'repo'); fs.mkdirSync(wt)
    writeManifest('live-range', { status: 'running', worktrees: [{ worktreePath: wt, repoDir: path.join(root, 'repo-dir'), base: sha, commits: [] }] })
    queueGit([`${'b'.repeat(40)}\t2026-01-01T00:00:00Z\t2026-01-01T00:00:00Z\tnew change\n`, ''])
    const result = await (await load()).getRunCommits('charter', 'live-range')
    const [command, args, options] = execFile.mock.calls[0]
    expect(command).toBe('git'); expect(args).toContain('-C'); expect(args[args.indexOf('-C') + 1]).toBe(wt)
    expect(args).toContain('--end-of-options')
    expect(args.indexOf(`${sha}..HEAD`)).toBeGreaterThan(args.indexOf('--end-of-options'))
    expect(args).not.toContain(path.join(root, 'repo-dir'))
    expect(options).toMatchObject({ shell: false, timeout: 1500, maxBuffer: 256 * 1024 })
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: 'b'.repeat(40), subject: 'new change' })])
  })

  it.each([undefined, 'main', 'g'.repeat(40), 'b'.repeat(39)])('falls back to canonical manifest commits without Git for missing or invalid base %s', async (base) => {
    const wt = path.join(root, `repo-${String(base)}`); fs.mkdirSync(wt)
    writeManifest('base-fallback', { status: 'running', worktrees: [{ worktreePath: wt, base, commits: [{ hash: sha, subject: 'manifest commit' }] }] })
    const result = await (await load()).getRunCommits('charter', 'base-fallback')
    expect(execFile).not.toHaveBeenCalled()
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: sha, subject: 'manifest commit' })])
    expect(result.worktrees[0].source).toBe('persisted')
  })

  it('never queries repoDir Git for run commits after the worktree was removed', async () => {
    const repo = path.join(root, 'still-present-repo'); fs.mkdirSync(repo)
    writeManifest('removed', { status: 'running', worktrees: [{ worktreePath: path.join(root, 'removed-worktree'), repoDir: repo, base: sha, commits: [{ hash: sha, subject: 'saved commit' }] }] })
    const result = await (await load()).getRunCommits('charter', 'removed')
    expect(execFile).not.toHaveBeenCalled()
    expect(result.worktrees[0].commits[0]).toMatchObject({ hash: sha, subject: 'saved commit' })
  })

  it('uses the manifest commit list as canonical for a finished run even when a worktree remains', async () => {
    const wt = path.join(root, 'finished-wt'); fs.mkdirSync(wt)
    writeManifest('finished', { status: 'completed', worktrees: [{ worktreePath: wt, base: sha, commits: [{ hash: sha, subject: 'canonical finished commit' }] }] })
    const result = await (await load()).getRunCommits('charter', 'finished')
    expect(execFile).not.toHaveBeenCalled()
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: sha, subject: 'canonical finished commit' })])
  })

  it('caps live history at 5,000 and reports truncation while totals and pages describe only that capped set', async () => {
    const wt = path.join(root, 'large-wt'); fs.mkdirSync(wt)
    writeManifest('capped', { status: 'running', worktrees: [{ worktreePath: wt, base: sha, commits: [] }] })
    const log = Array.from({ length: 5001 }, (_, index) => `${index.toString(16).padStart(40, '0')}\t2026-01-01T00:00:00Z\t2026-01-01T00:00:00Z\tcommit ${index}`).join('\n') + '\n'
    queueGit([log, '', log, ''])
    const first = await (await load()).getRunCommits('charter', 'capped', { page: 1, page_size: 100 })
    expect(first.total).toBe(5000); expect(first.items).toHaveLength(100); expect(first.page).toBe(1); expect(first.page_size).toBe(100)
    expect(first.worktrees[0]).toMatchObject({ degraded: true, truncated: true })
    const second = await (await load()).getRunCommits('charter', 'capped', { page: 50, page_size: 100 })
    expect(second.total).toBe(5000); expect(second.items).toHaveLength(100); expect(second.page).toBe(50)
  })

  it('bounds worktrees, per-worktree summaries, page items, and long displayed fields on every page', async () => {
    const entries = Array.from({ length: 105 }, (_, wi) => ({
      worktreePath: '', branch: `branch-${wi}`, commits: Array.from({ length: 30 }, (_, ci) => ({ hash: (wi * 30 + ci + 1).toString(16).padStart(40, '0'), subject: 's'.repeat(700) })),
    }))
    writeManifest('bounded', { worktrees: entries })
    const get = (await load()).getRunCommits
    const first = await get('charter', 'bounded', { page: 1, page_size: 100 })
    const later = await get('charter', 'bounded', { page: 2, page_size: 100 })
    for (const response of [first, later]) {
      expect(response.worktrees.length).toBeLessThanOrEqual(100)
      expect(response.worktrees.every((worktree) => worktree.commits.length <= 25)).toBe(true)
      expect(response.items.length).toBeLessThanOrEqual(100)
      expect(response.items.every((item) => item.subject.length <= 512)).toBe(true)
      expect(JSON.stringify(response).length).toBeLessThan(2_000_000)
    }
    expect(first).toMatchObject({ page: 1, page_size: 100 })
    expect(later).toMatchObject({ page: 2, page_size: 100 })
  })

  it('matches string-array delivered hashes to commit records and preserves legacy delivered-object records', async () => {
    writeManifest('delivered-array', { worktrees: [{
      commits: [{ hash: sha, subject: 'delivered subject' }, { hash: 'b'.repeat(40), subject: 'branch subject' }],
      merge_evidence: { deliveredCommits: [sha] },
    }, {
      deliveredCommits: [{ hash: 'c'.repeat(40), subject: 'legacy delivered subject' }], commits: [],
    }] })
    const result = await (await load()).getRunCommits('charter', 'delivered-array')
    expect(result.worktrees[0].commits).toEqual(expect.arrayContaining([expect.objectContaining({ hash: sha, subject: 'delivered subject', provenance: 'merged' })]))
    expect(result.worktrees[1].commits).toEqual([expect.objectContaining({ hash: 'c'.repeat(40), subject: 'legacy delivered subject', provenance: 'merged' })])
  })
})
