import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { execFile }, execFile }))

const root = path.join('/tmp', `commit-detail-tests-${process.pid}`)
const sha = 'a'.repeat(40)
const worktree = path.join(root, 'repo')
function writeManifest(run: string, value: unknown) {
  const dir = path.join(root, 'charter', run)
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(value))
}
function git(output: string) {
  execFile.mockImplementationOnce((_cmd: string, _args: string[], _opts: unknown, cb: Function) => cb(null, output, ''))
}
beforeEach(() => {
  vi.resetModules(); execFile.mockReset(); fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(worktree, { recursive: true })
  process.env.AGENT_TEAMS_DIR = root; process.env.HANGAR_TRUSTED_REPO_ROOTS = root
})
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })
async function details() { return import('@/lib/data/commitDetails') }

describe('persisted and live commit detail data', () => {
  it('selects the exact bounded manifest worktree and exact full hash, deriving display short SHA', async () => {
    writeManifest('one', { worktrees: [{ worktreePath: worktree, commits: [{ hash: sha, subject: 'saved', authorName: 'Ada' }] }, { worktreePath: path.join(root, 'other'), commits: [] }] })
    process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
    const d = await details(); const result = await d.getCommitDetail('charter', 'one', sha, 0)
    expect(result).toMatchObject({ state: 'persisted-only', source: 'persisted', header: { sha, shortSha: sha.slice(0, 8), subject: 'saved' } })
    expect(execFile).not.toHaveBeenCalled()
  })

  it.each(['short', 'a'.repeat(39), '--upload-pack=evil', 'a'.repeat(65)])('rejects non-full hash selector %s before Git', async (hash) => {
    writeManifest('unsafe', { worktrees: [{ worktreePath: worktree, commits: [{ hash: sha, subject: 'saved' }] }] })
    await expect((await details()).getCommitDetail('charter', 'unsafe', hash, 0)).rejects.toMatchObject({ code: 'EINVAL' })
    expect(execFile).not.toHaveBeenCalled()
  })

  it('does not prefix-match a valid hash and reports missing commit without invoking Git', async () => {
    writeManifest('missing', { worktrees: [{ worktreePath: worktree, commits: [{ hash: sha, subject: 'saved' }] }] })
    const result = await (await details()).getCommitDetail('charter', 'missing', 'b'.repeat(40), 0)
    expect(result).toMatchObject({ state: 'missing-commit', source: 'none' }); expect(execFile).not.toHaveBeenCalled()
  })

  it('runs fixed argv with shell disabled and parses header, rename, binary, hunks, lines and uncommitted changes', async () => {
    writeManifest('live', { worktrees: [{ worktreePath: worktree, deliveredCommits: [{ hash: sha, subject: 'persisted subject' }] }] })
    git(`${sha}\0Alice\0alice@example.com\x002024-01-02T03:04:05Z\0Bob\0bob@example.com\x002024-01-03T03:04:05Z\0Subject\n\nBody\n`)
    git(`R100\told.ts\tnew.ts\nM\t1\t2\tsrc/a.ts\n-\t-\timage.png\n`)
    git('diff --git a/src/a.ts b/src/a.ts\n@@ -1,2 +1,3 @@\n old\n-removed\n+added\n')
    git(' M tracked.ts\n?? untracked.txt\n')
    const result = await (await details()).getCommitDetail('charter', 'live', sha, 0)
    expect(result).toMatchObject({ state: 'ok', source: 'live', header: { sha, shortSha: sha.slice(0, 8), subject: 'Subject', message: expect.stringContaining('Body'), authorName: 'Alice', committerName: 'Bob' }, summary: { filesChanged: 2, additions: 1, deletions: 2, renamedFiles: 1 } })
    expect(result.uncommittedChanges).toEqual([{ status: 'M', path: 'tracked.ts' }, { status: '??', path: 'untracked.txt' }])
    expect(result.files[0].lines).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'hunk' }), expect.objectContaining({ kind: 'addition', newLine: 2 }), expect.objectContaining({ kind: 'deletion', oldLine: 2 })]))
    expect(execFile).toHaveBeenCalledWith('git', expect.arrayContaining(['-C', worktree, 'show']), expect.objectContaining({ shell: false, timeout: 1500, maxBuffer: 256 * 1024 }), expect.any(Function))
    for (const call of execFile.mock.calls) expect(call[1].at(-1)).toBe('--')
  })

  it('returns explicit persisted-only for a valid saved commit when the selected worktree is gone', async () => {
    writeManifest('gone', { worktrees: [{ worktreePath: path.join(root, 'gone'), commits: [{ hash: sha, subject: 'saved' }] }] })
    const result = await (await details()).getCommitDetail('charter', 'gone', sha, 0)
    expect(result).toMatchObject({ state: 'persisted-only', source: 'persisted' }); expect(JSON.stringify(result)).not.toMatch(/\/tmp\/|secret|stderr/)
  })

  it.each([-1, 1.2, 999999999, '0' as unknown as number])('rejects invalid worktree index %s and duplicate/unsafe selection', async (index) => {
    writeManifest('index', { worktrees: [{ worktreePath: worktree, commits: [{ hash: sha, subject: 'saved' }] }] })
    await expect((await details()).getCommitDetail('charter', 'index', sha, index)).rejects.toMatchObject({ code: 'EINVAL' })
  })

  it('sanitizes control characters and treats malformed metadata as null', async () => {
    writeManifest('metadata', { worktrees: [{ worktreePath: worktree, commits: [{ hash: sha, subject: 'saved' }] }] })
    git(`${sha}\0A\u0007lice\0not-email\0not-date\0C\0bad\0bad-date\0Subject\u0000\nBody\u0001\n`); git(''); git(''); git('')
    const result = await (await details()).getCommitDetail('charter', 'metadata', sha, 0)
    expect(result.header.message).not.toMatch(/\u0001|\u0007/); expect(result.header.authorEmail).toBeNull(); expect(result.header.authoredAt).toBeNull()
  })
})
