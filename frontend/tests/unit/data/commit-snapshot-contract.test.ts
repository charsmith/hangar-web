import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { execFile }, execFile }))

const root = path.join('/tmp', `commit-snapshot-contract-${process.pid}`)
const sha = 'a'.repeat(40)
const otherSha = 'b'.repeat(40)
const originalEnv = { ...process.env }
const header = {
  subject: 'saved snapshot subject', message: 'saved snapshot subject\n\nBody', authorName: 'Ada', authorEmail: 'ada@example.com', authoredAt: '2026-01-01T00:00:00Z',
  committerName: 'Bob', committerEmail: 'bob@example.com', committedAt: '2026-01-02T00:00:00Z',
}
function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1, hash: sha, capturedAt: '2026-01-03T00:00:00Z', header,
    summary: { filesChanged: 1, additions: 1, deletions: 1, binaryFiles: 0, renamedFiles: 0, filesOmitted: 0, filesNotListed: 0 },
    files: [{ path: 'src/file.ts', status: 'modified', additions: 1, deletions: 1, binary: false, patchState: 'complete', patch: 'diff --git a/src/file.ts b/src/file.ts\nindex 123..456 100644\n--- a/src/file.ts\n+++ b/src/file.ts\n@@ -1 +1 @@\n-old\n+new\n' }],
    diffState: 'complete', ...overrides,
  }
}
function writeManifest(run: string, commits: unknown[] = [{ hash: sha, subject: 'manifest subject' }], extras: Record<string, unknown> = {}) {
  const runDir = path.join(root, 'charter', run)
  fs.mkdirSync(path.join(runDir, 'session'), { recursive: true })
  fs.writeFileSync(path.join(runDir, 'session', 'manifest.json'), JSON.stringify({ worktrees: [{ worktreePath: path.join(root, 'removed-wt'), commits, ...extras }] }))
  return runDir
}
function writeSnapshot(runDir: string, value: unknown, selectedSha = sha) {
  const dir = path.join(runDir, 'session', 'commit-details', 'v1')
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `${selectedSha.toLowerCase()}.json`), JSON.stringify(value))
}
beforeEach(() => {
  vi.resetModules(); execFile.mockReset(); fs.rmSync(root, { recursive: true, force: true }); fs.mkdirSync(root, { recursive: true })
  process.env.AGENT_TEAMS_DIR = root; process.env.HANGAR_TRUSTED_REPO_ROOTS = root
  execFile.mockImplementation((_command: string, _args: string[], _options: unknown, callback: Function) => callback(new Error('unexpected Git invocation'), '', ''))
})
afterEach(() => { process.env = { ...originalEnv }; fs.rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks() })
async function details() { return import('@/lib/data/commitDetails') }
async function get(run: string, selected = sha, index = 0) { return (await details()).getCommitDetail('charter', run, selected, index) }

describe('authorized SHA-keyed V1 snapshots', () => {
  it('loads an authorized valid snapshot after worktree removal and parses the saved patch into file diff lines', async () => {
    const runDir = writeManifest('saved')
    writeSnapshot(runDir, snapshot())
    const result = await get('saved')
    expect(execFile).not.toHaveBeenCalled()
    expect(result).toMatchObject({ state: 'ok', source: 'persisted', inspectionSource: 'snapshot', header: { sha, subject: 'saved snapshot subject' }, summary: { filesChanged: 1, additions: 1, deletions: 1, filesOmitted: 0, filesNotListed: 0 } })
    expect(result.files[0]).toMatchObject({ file: { path: 'src/file.ts', patchState: 'complete' } })
    expect(result.files[0].lines).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'deletion', text: 'old' }), expect.objectContaining({ kind: 'addition', text: 'new' })]))
  })

  it('uses string-array merge evidence to label an authorized saved snapshot as merged', async () => {
    const runDir = writeManifest('merged-snapshot', [{ hash: sha, subject: 'delivered by merge evidence' }], {
      merge_evidence: { deliveredCommits: [sha] },
    })
    writeSnapshot(runDir, snapshot())

    const result = await get('merged-snapshot')

    expect(result).toMatchObject({ state: 'ok', inspectionSource: 'snapshot', header: { sha, provenance: 'merged' } })
  })

  it('authorizes snapshot detail from the exact selected worktree even when the matching commit is after position 25', async () => {
    const commits = Array.from({ length: 30 }, (_, index) => ({ hash: `${(index + 1).toString(16).padStart(40, '0')}`, subject: `commit ${index + 1}` }))
    const selected = commits[25].hash
    const runDir = writeManifest('position-26', commits)
    writeSnapshot(runDir, snapshot({ hash: selected }), selected)
    const result = await get('position-26', selected)
    expect(result).toMatchObject({ state: 'ok', header: { sha: selected } })
    expect(result.source).toBe('persisted')
  })

  it('requires exact manifest hash membership and never prefix-authorizes or reads another worktree snapshot', async () => {
    const runDir = writeManifest('authorization', [{ hash: sha, subject: 'authorized' }])
    writeSnapshot(runDir, snapshot({ hash: otherSha }), otherSha)
    const missing = await get('authorization', otherSha)
    expect(missing.state).toBe('missing-commit')
    expect(execFile).not.toHaveBeenCalled()
  })

  it.each([
    ['different snapshot hash', snapshot({ hash: otherSha })],
    ['unsupported schema', snapshot({ schemaVersion: 2 })],
    ['complete patch without diff header', snapshot({ files: [{ ...snapshot().files[0], patch: '--- a/file\n+++ b/file\n' }] })],
    ['truncated patch without diff header', snapshot({ diffState: 'partial', files: [{ ...snapshot().files[0], patchState: 'truncated', patch: 'prefix only' }] })],
    ['omitted patch carrying text', snapshot({ diffState: 'partial', summary: { ...snapshot().summary, filesOmitted: 1 }, files: [{ ...snapshot().files[0], patchState: 'omitted', patch: 'diff --git a/x b/x' }] })],
    ['binary patch carrying text', snapshot({ summary: { ...snapshot().summary, binaryFiles: 1 }, files: [{ ...snapshot().files[0], binary: true, patchState: 'binary', patch: 'diff --git a/x b/x' }] })],
    ['empty patch carrying even a diff header', snapshot({ summary: { ...snapshot().summary, additions: 0, deletions: 0 }, files: [{ ...snapshot().files[0], additions: 0, deletions: 0, patchState: 'empty', patch: 'diff --git a/x b/x' }] })],
    ['wrong filesOmitted total', snapshot({ summary: { ...snapshot().summary, filesOmitted: 1 }, diffState: 'partial' })],
    ['wrong filesNotListed total', snapshot({ summary: { ...snapshot().summary, filesChanged: 2, filesNotListed: 0 } })],
    ['summary additions differ from listed file totals', snapshot({ summary: { ...snapshot().summary, additions: 4 } })],
    ['partial state with fully complete listed files', snapshot({ diffState: 'partial' })],
  ])('rejects malformed snapshot: %s', async (label, invalidSnapshot) => {
    const runDir = writeManifest(`invalid-${label.replace(/\W/g, '-')}`)
    writeSnapshot(runDir, invalidSnapshot)
    const result = await get(`invalid-${label.replace(/\W/g, '-')}`)
    expect(result.state).not.toBe('ok')
    expect(JSON.stringify(result)).not.toMatch(/secret|stderr|\/tmp\//)
  })

  it('measures patch limits in UTF-8 bytes and accepts a producer-sized 256 KiB patch', async () => {
    const runDir = writeManifest('utf8-patch')
    const prefix = 'diff --git a/src/unicode.ts b/src/unicode.ts\n'
    const patch = prefix + 'é'.repeat(Math.floor((256 * 1024 - Buffer.byteLength(prefix)) / 2))
    expect(Buffer.byteLength(patch)).toBeLessThanOrEqual(256 * 1024)
    writeSnapshot(runDir, snapshot({ files: [{ ...snapshot().files[0], path: 'src/unicode.ts', patch }] }))
    expect((await get('utf8-patch')).source).toBe('persisted')

    const overCapRun = writeManifest('utf8-over-cap')
    const overCapPatch = prefix + 'é'.repeat(Math.ceil((256 * 1024 - Buffer.byteLength(prefix)) / 2))
    expect(Buffer.byteLength(overCapPatch)).toBeGreaterThan(256 * 1024)
    writeSnapshot(overCapRun, snapshot({ files: [{ ...snapshot().files[0], path: 'src/unicode.ts', patch: overCapPatch }] }))
    expect((await get('utf8-over-cap')).state).not.toBe('ok')
  })

  it('accepts at most 500 listed files and requires an unlisted-file snapshot to be partial with totals no smaller than listed sums', async () => {
    const validRun = writeManifest('unlisted-files')
    const validFile = snapshot().files[0]
    writeSnapshot(validRun, snapshot({
      summary: { filesChanged: 2, additions: 3, deletions: 2, binaryFiles: 0, renamedFiles: 0, filesOmitted: 0, filesNotListed: 1 },
      files: [validFile], diffState: 'partial',
    }))
    expect((await get('unlisted-files')).source).toBe('persisted')

    const tooManyRun = writeManifest('too-many-files')
    const files = Array.from({ length: 501 }, (_, index) => ({ ...validFile, path: `file-${index}.txt` }))
    writeSnapshot(tooManyRun, snapshot({ summary: { filesChanged: 501, additions: 501, deletions: 501, binaryFiles: 0, renamedFiles: 0, filesOmitted: 0, filesNotListed: 0 }, files }))
    expect((await get('too-many-files')).state).not.toBe('ok')
  })

  it('accepts a no-content file with no patch property and does not invent an empty text diff', async () => {
    const runDir = writeManifest('empty-patch')
    writeSnapshot(runDir, snapshot({
      summary: { filesChanged: 1, additions: 0, deletions: 0, binaryFiles: 0, renamedFiles: 0, filesOmitted: 0, filesNotListed: 0 },
      files: [{ path: 'empty.txt', status: 'modified', additions: 0, deletions: 0, binary: false, patchState: 'empty' }],
    }))
    const result = await get('empty-patch')
    expect(result.state).toBe('ok')
    expect(result.files[0].file.patchState).toBe('empty')
    expect(result.files[0].file).not.toHaveProperty('patch')
    expect(result.files[0].lines).toEqual([])
  })

  it('uses a valid snapshot after live Git failure but successful live-empty inspection is authoritative', async () => {
    const fallbackDir = writeManifest('fallback')
    writeSnapshot(fallbackDir, snapshot())
    const worktree = path.join(root, 'live-wt'); fs.mkdirSync(worktree)
    // A valid trusted live path takes priority; all failed Git calls fall through to the authorized snapshot.
    const fallbackManifest = path.join(root, 'charter', 'fallback', 'session', 'manifest.json')
    fs.writeFileSync(fallbackManifest, JSON.stringify({ worktrees: [{ worktreePath: worktree, commits: [{ hash: sha, subject: 'saved' }] }] }))
    execFile.mockImplementation((_command: string, _args: string[], _options: unknown, callback: Function) => callback(new Error('private git failure'), '', 'private stderr'))
    const fallback = await get('fallback')
    expect(fallback).toMatchObject({ state: 'ok', source: 'persisted', inspectionSource: 'snapshot' })

    execFile.mockReset()
    const liveDir = writeManifest('live-empty', [{ hash: sha, subject: 'manifest stale' }], { worktreePath: worktree })
    writeSnapshot(liveDir, snapshot({ header: { ...header, subject: 'stale snapshot' } }))
    const outputs = [[sha, 'Ada', 'ada@example.com', '2026-01-01T00:00:00Z', 'Bob', 'bob@example.com', '2026-01-02T00:00:00Z', 'Live empty'].join('\0') + '\n', '', '', '']
    outputs.forEach((output) => execFile.mockImplementationOnce((_command: string, _args: string[], _options: unknown, callback: Function) => callback(null, output, '')))
    const live = await get('live-empty')
    expect(live).toMatchObject({ state: 'empty', source: 'live' })
    expect(live.files).toEqual([])
  })

  it('preserves legacy metadata-only detail without claiming that absent patch data is an empty diff', async () => {
    writeManifest('legacy-only')
    const result = await get('legacy-only')
    expect(result.state).toBe('persisted-only')
    expect(result).not.toHaveProperty('files')
    expect(result.message).toMatch(/diff unavailable/i)
  })

  it('rejects a symlinked snapshot artifact and symlinked artifact directory', async () => {
    const linkedFileRun = writeManifest('linked-file')
    const outside = path.join(root, 'outside.json'); fs.writeFileSync(outside, JSON.stringify(snapshot()))
    const artifact = path.join(linkedFileRun, 'session', 'commit-details', 'v1', `${sha}.json`)
    fs.mkdirSync(path.dirname(artifact), { recursive: true }); fs.symlinkSync(outside, artifact)
    expect((await get('linked-file')).state).not.toBe('ok')

    const linkedDirRun = writeManifest('linked-directory')
    const v1 = path.join(linkedDirRun, 'session', 'commit-details', 'v1')
    fs.mkdirSync(path.dirname(v1), { recursive: true }); fs.rmSync(v1, { recursive: true, force: true }); fs.symlinkSync(path.dirname(outside), v1, 'dir')
    expect((await get('linked-directory')).state).not.toBe('ok')
  })

  it('reads a valid 10 MiB V1 artifact at the producer aggregate byte limit', async () => {
    const runDir = writeManifest('ten-megabyte')
    const prefix = (index: number): string => `diff --git a/file-${index}.txt b/file-${index}.txt\n`
    const baseFiles = Array.from({ length: 40 }, (_, index) => ({ path: `file-${index}.txt`, status: 'modified', additions: 0, deletions: 0, binary: false, patchState: 'complete', patch: prefix(index) }))
    const base = snapshot({ summary: { filesChanged: 40, additions: 0, deletions: 0, binaryFiles: 0, renamedFiles: 0, filesOmitted: 0, filesNotListed: 0 }, files: baseFiles })
    const targetBytes = 10 * 1024 * 1024
    let remaining = targetBytes - Buffer.byteLength(JSON.stringify(base))
    const files = baseFiles.map((file, index) => {
      const capacity = 256 * 1024 - Buffer.byteLength(file.patch)
      const extra = Math.min(capacity, Math.ceil(remaining / (baseFiles.length - index)))
      remaining -= extra
      return { ...file, patch: file.patch + 'x'.repeat(extra) }
    })
    expect(remaining).toBe(0)
    const artifact = snapshot({ summary: { filesChanged: 40, additions: 0, deletions: 0, binaryFiles: 0, renamedFiles: 0, filesOmitted: 0, filesNotListed: 0 }, files })
    expect(Buffer.byteLength(JSON.stringify(artifact))).toBe(targetBytes)
    writeSnapshot(runDir, artifact)
    expect((await get('ten-megabyte')).state).toBe('ok')
  })

  it('checks the snapshot file-size cap before passing artifact contents to JSON parsing', async () => {
    const runDir = writeManifest('oversized')
    const artifact = path.join(runDir, 'session', 'commit-details', 'v1', `${sha}.json`)
    fs.mkdirSync(path.dirname(artifact), { recursive: true }); fs.writeFileSync(artifact, '{' + 'x'.repeat(10 * 1024 * 1024))
    const parse = vi.spyOn(JSON, 'parse')
    const result = await get('oversized')
    expect(result.state).not.toBe('ok')
    expect(parse.mock.calls.some(([input]) => typeof input === 'string' && input.length > 10 * 1024 * 1024)).toBe(false)
  })
})
