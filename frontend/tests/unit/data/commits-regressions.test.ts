import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { execFile }, execFile }))

const root = path.join('/tmp', `commits-regressions-${process.pid}`)
const sha40 = 'A'.repeat(40)
const sha64 = 'b'.repeat(64)
function manifest(run: string, value: unknown) {
  const dir = path.join(root, 'charter', run)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(value))
}

beforeEach(() => {
  vi.resetModules()
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  process.env.AGENT_TEAMS_DIR = root
  process.env.HANGAR_TRUSTED_REPO_ROOTS = ''
  execFile.mockReset()
})
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function loadData() { return import('@/lib/data/commits') }

describe('commit list normalization regressions', () => {
  it('deduplicates a SHA only within each worktree while retaining every context and merged primary provenance', async () => {
    manifest('dedup', {
      worktrees: [
        {
          worktreePath: '',
          deliveredCommits: [{ hash: sha40, subject: 'delivered subject' }],
          commits: [
            { hash: sha40.toLowerCase(), subject: 'branch subject' },
            { hash: sha64, subject: 'independent branch commit' },
          ],
        },
        {
          worktreePath: '',
          deliveredCommits: [{ hash: sha40, subject: 'same SHA in another worktree' }],
        },
      ],
    })

    const result = await (await loadData()).getRunCommits('charter', 'dedup')
    expect(result.worktrees).toHaveLength(2)
    expect(result.worktrees[0].commits).toHaveLength(2)
    expect(result.worktrees[0].commits[0]).toMatchObject({
      hash: sha40,
      subject: 'delivered subject',
      provenance: 'merged',
      contexts: [
        { source: 'delivered', provenance: 'merged' },
        { source: 'branch', provenance: 'branch' },
      ],
    })
    expect(result.worktrees[1].commits).toHaveLength(1)
    expect(result.worktrees[1].commits[0].hash.toLowerCase()).toBe(sha40.toLowerCase())
  })

  it('rejects every hash whose length is not exactly 40 or 64 hexadecimal characters', async () => {
    manifest('hash-lengths', {
      worktrees: [{
        worktreePath: '',
        commits: [
          { hash: 'c'.repeat(39), subject: 'too short' },
          { hash: 'd'.repeat(41), subject: 'between lengths' },
          { hash: 'e'.repeat(63), subject: 'between 40 and 64' },
          { hash: 'f'.repeat(65), subject: 'too long' },
          { hash: 'g'.repeat(40), subject: 'not hexadecimal' },
          { hash: sha40, subject: 'valid 40' },
          { hash: sha64, subject: 'valid 64' },
        ],
      }],
    })

    const result = await (await loadData()).getRunCommits('charter', 'hash-lengths')
    expect(result.worktrees[0].commits.map((commit) => commit.hash)).toEqual([sha40, sha64])
  })

  it('normalizes malformed path metadata to null and reports diagnostics without exposing raw values', async () => {
    manifest('diagnostics', {
      worktrees: [{
        kind: 'shared',
        worktreePath: 42,
        path: { secret: '/raw/path' },
        repoDir: ['not', 'a', 'path'],
        commits: [{ hash: sha40, subject: 'saved' }],
      }],
    })

    const result = await (await loadData()).getRunCommits('charter', 'diagnostics')
    expect(result.worktrees).toHaveLength(1)
    const worktree = result.worktrees[0] as unknown as Record<string, unknown>
    expect(worktree.worktreePath).toBeNull()
    expect(worktree.path).toBeNull()
    expect(worktree.repoDir).toBeNull()
    expect(worktree.pathDiagnostics).toMatchObject({
      path: expect.objectContaining({ value: null }),
      worktreePath: expect.objectContaining({ value: null }),
      repoDir: expect.objectContaining({ value: null }),
    })
    expect(JSON.stringify(worktree.pathDiagnostics)).not.toContain('/raw/path')
  })

  it('returns a deterministic paginated envelope with flattened items while retaining compatibility worktrees', async () => {
    manifest('paged', {
      worktrees: [
        { worktreePath: '', commits: [{ hash: sha40, subject: 'first' }] },
        { worktreePath: '', commits: [{ hash: sha64, subject: 'second' }] },
      ],
    })

    const getRunCommits = (await loadData()).getRunCommits as unknown as (...args: unknown[]) => Promise<unknown>
    const result = await getRunCommits('charter', 'paged', { page: 2, page_size: 1 }) as Record<string, unknown>
    expect(result).toMatchObject({ charter: 'charter', run_id: 'paged', page: 2, page_size: 1, total: 2 })
    expect(result.worktrees).toEqual(expect.any(Array))
    expect(result.items).toEqual(expect.any(Array))
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      hash: sha64,
      worktreeIndex: 1,
      worktreePath: null,
      worktreeSource: 'persisted',
      contexts: [{ source: 'branch', provenance: 'branch' }],
    })
  })

  it('aggregates the same SHA globally while retaining duplicate compatibility records and two locations', async () => {
    manifest('global-dedup', {
      worktrees: [
        { path: '/not-trusted/one', commits: [{ hash: sha40, subject: 'first occurrence' }] },
        { path: '/not-trusted/two', commits: [{ hash: sha40.toLowerCase(), subject: 'second occurrence' }] },
      ],
    })
    const result = await (await loadData()).getRunCommits('charter', 'global-dedup')
    expect(result.worktrees).toHaveLength(2)
    expect(result.worktrees[0].commits).toHaveLength(1)
    expect(result.worktrees[1].commits).toHaveLength(1)
    expect(result.total).toBe(1)
    expect(result.items).toHaveLength(1)
    expect(result.items[0].locations).toHaveLength(2)
    expect(result.items[0].locations.map((location: { worktreeIndex: number }) => location.worktreeIndex)).toEqual([0, 1])
    expect(result.items[0].timestamp).toBeNull()
  })

  it('records a single same-worktree occurrence with delivered and branch contexts', async () => {
    manifest('contexts', { worktrees: [{ deliveredCommits: [{ hash: sha40, subject: 'delivered' }], commits: [{ hash: sha40, subject: 'branch' }] }] })
    const result = await (await loadData()).getRunCommits('charter', 'contexts')
    expect(result.worktrees[0].commits).toHaveLength(1)
    expect(result.worktrees[0].commits[0].contexts).toEqual([
      { source: 'delivered', provenance: 'merged' }, { source: 'branch', provenance: 'branch' },
    ])
    expect(result.items).toHaveLength(1)
    expect(result.items[0].locations).toHaveLength(1)
    expect(result.items[0].locations[0]).toMatchObject({ worktreeIndex: 0, locationSource: 'persisted', worktreeSource: 'persisted', provenance: 'merged', timestamp: null })
  })

  it('normalizes live committer then author timestamps and handles invalid or missing dates', async () => {
    const liveRoot = path.join(root, 'live-root'); const repo = path.join(liveRoot, 'repo')
    fs.mkdirSync(repo, { recursive: true }); process.env.HANGAR_TRUSTED_REPO_ROOTS = liveRoot
    manifest('live-dates', { worktrees: [{ worktreePath: repo, commits: [] }] })
    execFile.mockImplementation((_command: string, args: string[], _options: unknown, callback: (error: Error | null, stdout: string) => void) => {
      if (args.includes('log')) callback(null, `${sha40}\x00not-a-date\x002026-04-03T04:05:06-04:00\x00uses author fallback\n${sha64}\x00not-a-date\x00not-a-date\x00invalid date\n`)
      else callback(null, '')
    })
    const result = await (await loadData()).getRunCommits('charter', 'live-dates')
    expect(result.items).toHaveLength(2)
    expect(result.items[0]).toMatchObject({ hash: sha40, worktreeSource: 'live', timestamp: '2026-04-03T08:05:06.000Z' })
    expect(result.items[0].locations[0]).toMatchObject({ locationSource: 'live', timestamp: '2026-04-03T08:05:06.000Z' })
    expect(result.items[1].timestamp).toBeNull()
  })

  it('orders unique timeline items by timestamp descending with SHA and occurrence tie breaks', async () => {
    const liveRoot = path.join(root, 'timeline-root'); const repo = path.join(liveRoot, 'repo')
    fs.mkdirSync(repo, { recursive: true }); process.env.HANGAR_TRUSTED_REPO_ROOTS = liveRoot
    manifest('timeline', { worktrees: [{ worktreePath: repo, commits: [] }] })
    execFile.mockImplementation((_command: string, args: string[], _options: unknown, callback: (error: Error | null, stdout: string) => void) => {
      if (args.includes('log')) callback(null, `${sha40}\x002024-01-01T00:00:00Z\x002024-01-01T00:00:00Z\x00old\n${sha64}\x002025-01-01T00:00:00Z\x002025-01-01T00:00:00Z\x00new\n`)
      else callback(null, '')
    })
    const result = await (await loadData()).getRunCommits('charter', 'timeline', { page: 1, page_size: 1 })
    expect(result.total).toBe(2)
    expect(result.items).toHaveLength(1)
    expect(result.items[0].hash).toBe(sha64)
    const second = await (await loadData()).getRunCommits('charter', 'timeline', { page: 2, page_size: 1 })
    expect(second.items[0].hash).toBe(sha40)
  })
})
