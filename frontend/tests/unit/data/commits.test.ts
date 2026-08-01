import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { execFile }, execFile }))

const root = path.join('/tmp', `commits-tests-${process.pid}`)
const originalEnv = { ...process.env }
function manifest(run: string, value: Record<string, unknown>, session = false) {
  const dir = path.join(root, 'charter', run, ...(session ? ['session'] : []))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(value))
}
function gitOutputs(worktree: string, ...outputs: string[]) {
  outputs.forEach((output) => execFile.mockImplementationOnce((_cmd: string, args: string[], _opts: unknown, cb: Function) => {
    expect(args).toEqual(expect.arrayContaining(['-C', worktree]))
    cb(null, output, '')
  }))
}
function gitJson(worktree: string, value: unknown) { gitOutputs(worktree, JSON.stringify(value), '') }
beforeEach(() => {
  vi.resetModules()
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  process.env.AGENT_TEAMS_DIR = root
  process.env.HANGAR_TRUSTED_REPO_ROOTS = root
  execFile.mockReset()
})
afterEach(() => { process.env = { ...originalEnv }; fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })

async function data() { return import('@/lib/data/commits') }

describe('run commit provenance normalization', () => {
  it('normalizes legacy worktree commits into branch provenance and preserves full hashes', async () => {
    const worktree = path.join(root, 'repo')
    fs.mkdirSync(worktree, { recursive: true })
    manifest('legacy', { worktrees: [{ path: worktree, branch: 'feature/x', commits: [{ hash: 'a'.repeat(40), subject: 'legacy commit' }] }] })
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const { getRunCommits } = await data()
    const result = await getRunCommits('charter', 'legacy')
    expect(result.worktrees[0]).toMatchObject({ path: worktree, branch: 'feature/x', source: 'persisted' })
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: 'a'.repeat(40), subject: 'legacy commit', provenance: 'branch' })])
  })

  it('uses delivered commits as merged provenance and reports no-change evidence as a valid empty snapshot', async () => {
    const worktree = path.join(root, 'repo'); fs.mkdirSync(worktree, { recursive: true })
    manifest('new', { worktrees: [{ path: worktree, branch: 'feature', deliveredCommits: [{ hash: 'b'.repeat(40), subject: 'merged' }], commits: [{ hash: 'c'.repeat(40), subject: 'branch' }], no_changes_evidence: { verified: true } }] }, true)
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const { getRunCommits } = await data(); const result = await getRunCommits('charter', 'new')
    expect(result.worktrees[0].commits).toEqual(expect.arrayContaining([
      expect.objectContaining({ hash: 'b'.repeat(40), provenance: 'merged' }),
      expect.objectContaining({ hash: 'c'.repeat(40), provenance: 'branch' }),
    ]))
    expect(result.worktrees[0].changes).toEqual([])
    expect(result.worktrees[0].state).toBe('empty')
  })

  it('preserves typed shared-worktree metadata and persisted merge evidence without consulting Git', async () => {
    const worktree = path.join(root, 'shared-worktree'); fs.mkdirSync(worktree, { recursive: true })
    manifest('shared-metadata', {
      worktrees: [{
        kind: 'shared', memberName: 'worker-a', worktreePath: worktree, repoDir: '/display/only/repo',
        branch: 'feature/shared', base: 'base-branch', branch_disposition: 'merged',
        deliveredCommits: [{ hash: '1'.repeat(40), subject: 'merged change' }],
        merge_evidence: { base: 'base-branch', targetHead: '2'.repeat(40), deliveredCommits: ['1'.repeat(40)], containedCommits: ['1'.repeat(40)] },
      }],
    })
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const result = await (await data()).getRunCommits('charter', 'shared-metadata')
    expect(result.worktrees).toHaveLength(1)
    expect(result.worktrees[0]).toMatchObject({
      path: worktree, kind: 'shared', memberName: 'worker-a', worktreePath: worktree,
      repoDir: '/display/only/repo', branch: 'feature/shared', base: 'base-branch', branch_disposition: 'merged',
      source: 'persisted', state: 'ok',
    })
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: '1'.repeat(40), provenance: 'merged' })])
    expect(result.worktrees[0].merge_evidence).toEqual(expect.objectContaining({ targetHead: '2'.repeat(40) }))
  })

  it('uses an explicitly present empty worktree path instead of inventing a legacy path', async () => {
    manifest('empty-target', { worktrees: [{ kind: 'target', worktreePath: '', path: '/legacy/path', repoDir: '/repo/display-only', branch: 'main', branch_disposition: 'no_changes', no_changes_evidence: { base: 'main', branchHead: '3'.repeat(40), statusPorcelain: '', zeroCommitsVerified: true } }] }, true)
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const result = await (await data()).getRunCommits('charter', 'empty-target')
    expect(result.worktrees[0]).toMatchObject({ path: null, worktreePath: null, repoDir: '/repo/display-only', branch: 'main', branch_disposition: 'no_changes', state: 'empty', source: 'persisted', pathDiagnostics: { worktreePath: { value: null, reason: 'empty' } } })
    expect(result.worktrees[0].path).not.toBe('/legacy/path')
    expect(result.worktrees[0].no_changes_evidence).toEqual(expect.objectContaining({ zeroCommitsVerified: true }))
  })

  it('does not derive a Git path from malformed worktree metadata', async () => {
    manifest('malformed-target', { worktrees: [{ kind: 'target', path: '/legacy/path', worktreePath: 42, repoDir: '/display/only/repo', branch: 'main', commits: [{ hash: '4'.repeat(40), subject: 'saved' }] }, { kind: 'shared', repoDir: '/another/repo' }] })
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const result = await (await data()).getRunCommits('charter', 'malformed-target')
    expect(result.worktrees).toHaveLength(2)
    expect(result.worktrees[0]).toMatchObject({ path: null, worktreePath: null, repoDir: '/display/only/repo', commits: [expect.objectContaining({ hash: '4'.repeat(40) })], pathDiagnostics: { worktreePath: { value: null, reason: 'invalid' }, path: { value: '/legacy/path', reason: 'untrusted' }, repoDir: { value: '/display/only/repo', reason: 'untrusted' } } })
    expect(result.worktrees[1]).toMatchObject({ path: null, worktreePath: null, repoDir: '/another/repo', pathDiagnostics: { path: { value: null, reason: 'missing' }, worktreePath: { value: null, reason: 'missing' } } })
    expect(execFile).not.toHaveBeenCalled()
  })

  it('parses real tab-delimited git log and porcelain status output', async () => {
    const worktree = path.join(root, 'repo'); fs.mkdirSync(worktree, { recursive: true })
    manifest('git-output', { worktrees: [{ path: worktree }] })
    gitOutputs(worktree, `${'1'.repeat(40)}\tsubject\twith tab\n`, ' M src/file\n?? new.txt\n')
    const result = await (await data()).getRunCommits('charter', 'git-output')
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: '1'.repeat(40), subject: 'subject\twith tab', provenance: 'branch' })])
    expect(result.worktrees[0].changes).toEqual([{ status: 'M', path: 'src/file' }, { status: '??', path: 'new.txt' }])
  })

  it('isolates malformed commit entries rather than discarding valid commits', async () => {
    const worktree = path.join(root, 'repo'); fs.mkdirSync(worktree, { recursive: true })
    manifest('malformed', { worktrees: [{ path: worktree, commits: [{ hash: 'd'.repeat(40), subject: 'valid' }, null, { hash: 'short' }, 'bad'] }] })
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const { getRunCommits } = await data(); const result = await getRunCommits('charter', 'malformed')
    expect(result.worktrees[0].commits).toEqual([expect.objectContaining({ hash: 'd'.repeat(40) })])
    expect(result.worktrees[0].degraded).toBe(true)
  })

  it('authoritatively returns a successful live empty snapshot instead of stale persisted data', async () => {
    const worktree = path.join(root, 'repo'); fs.mkdirSync(worktree, { recursive: true })
    manifest('live-empty', { worktrees: [{ path: worktree, commits: [{ hash: 'e'.repeat(40), subject: 'stale' }] }] })
    gitOutputs(worktree, '', '')
    const { getRunCommits } = await data(); const result = await getRunCommits('charter', 'live-empty')
    expect(result.worktrees[0].commits).toEqual([])
    expect(result.worktrees[0].source).toBe('live')
  })

  it('falls back to persisted evidence when live Git is unavailable and marks unavailable without evidence', async () => {
    const worktree = path.join(root, 'repo'); fs.mkdirSync(worktree, { recursive: true })
    manifest('fallback', { worktrees: [{ path: worktree, commits: [{ hash: 'f'.repeat(40), subject: 'saved' }] }] })
    execFile.mockImplementation((_c: string, _a: string[], _o: unknown, cb: Function) => cb(new Error('git unavailable'), '', 'secret stderr'))
    const { getRunCommits } = await data(); expect((await getRunCommits('charter', 'fallback')).worktrees[0].source).toBe('persisted')
    manifest('unavailable', { worktrees: [{ path: path.join(root, 'missing'), commits: [] }] })
    expect((await getRunCommits('charter', 'unavailable')).worktrees[0].state).toBe('unavailable')
  })
})

describe('Git command and path hardening', () => {
  it('uses fixed execFile arguments without a shell and enforces timeout and maxBuffer', async () => {
    const worktree = path.join(root, 'repo'); fs.mkdirSync(worktree, { recursive: true }); manifest('args', { worktrees: [{ path: worktree }] })
    execFile.mockImplementation((_c: string, _a: string[], opts: Record<string, unknown>, cb: Function) => { expect(opts).toMatchObject({ shell: false, timeout: 1500, maxBuffer: 256 * 1024 }); cb(null, '', '') })
    await (await data()).getRunCommits('charter', 'args'); expect(execFile).toHaveBeenCalledWith('git', expect.any(Array), expect.objectContaining({ shell: false, timeout: 1500, maxBuffer: 256 * 1024 }), expect.any(Function))
  })

  it.each(['../escape', '/tmp/not-trusted'])('rejects traversal and non-trusted worktrees', async (badPath) => {
    manifest('unsafe', { worktrees: [{ path: badPath, branch: '--upload-pack=evil' }] })
    const result = await (await data()).getRunCommits('charter', 'unsafe')
    expect(result.worktrees[0].state).toBe('unavailable'); expect(execFile).not.toHaveBeenCalled()
  })

  it('rejects symlink escapes, non-directories, and invalid branch refs', async () => {
    const outside = path.join('/tmp', `outside-${process.pid}`); fs.mkdirSync(outside, { recursive: true })
    const link = path.join(root, 'link'); fs.symlinkSync(outside, link); manifest('symlink', { worktrees: [{ path: link, branch: 'refs/heads/../../evil' }] })
    expect((await (await data()).getRunCommits('charter', 'symlink')).worktrees[0].state).toBe('unavailable')
    const file = path.join(root, 'file'); fs.writeFileSync(file, 'x'); manifest('file', { worktrees: [{ path: file, branch: 'main' }] })
    expect((await (await data()).getRunCommits('charter', 'file')).worktrees[0].state).toBe('unavailable')
    fs.rmSync(outside, { recursive: true, force: true })
  })
})
