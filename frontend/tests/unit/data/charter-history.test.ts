import fs from 'fs'
import path from 'path'
import { execFileSync as nodeExecFileSync } from 'child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initGitRepo, tempDir } from '../test-fs'

vi.mock('server-only', () => ({}))

const git = vi.hoisted(() => ({ execFileSync: vi.fn() }))
vi.mock('child_process', async () => {
  const actual = await vi.importActual<typeof import('child_process')>('child_process')
  git.execFileSync.mockImplementation(actual.execFileSync)
  return { ...actual, execFileSync: git.execFileSync }
})

const originalEnv = { ...process.env }
let root: string
let repository: string

beforeEach(() => {
  root = tempDir()
  repository = path.join(root, 'hangar')
  fs.mkdirSync(path.join(repository, 'charters'), { recursive: true })
  fs.writeFileSync(
    path.join(repository, 'charters/demo.yaml'),
    'kind: team\ndescription: historical\n'
  )
  initGitRepo(repository)
  process.env.HANGAR_DIR = repository
  process.env.CHARTERS_DIR = path.join(root, 'missing-charters')
  process.env.AGENT_TEAMS_DIR = path.join(root, 'runs')
  git.execFileSync.mockClear()
})

afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function history(): Promise<typeof import('@/lib/data/charters')> {
  return import('@/lib/data/charters')
}

describe('getCharterAtCommit security boundaries', () => {
  it('retrieves the exact historical charter from an isolated git repository', async () => {
    const commit = nodeExecFileSync('git', ['-C', repository, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim()
    fs.writeFileSync(
      path.join(repository, 'charters/demo.yaml'),
      'kind: team\ndescription: current\n'
    )

    const { getCharter, getCharterAtCommit } = await history()
    expect(getCharter('demo')).not.toBeNull()
    const historical = getCharterAtCommit('demo', commit)
    expect(historical).toContain('description: historical')
    expect(git.execFileSync).toHaveBeenCalledWith(
      'git',
      expect.arrayContaining(['show', `${commit}:charters/demo.yaml`]),
      expect.any(Object)
    )
  })

  it.each([
    ['', 'HEAD'],
    ['../demo', 'HEAD'],
    ['nested/demo', 'HEAD'],
    ['-demo', 'HEAD'],
    ['demo', ''],
    ['demo', '../HEAD'],
    ['demo', 'refs/heads/main'],
    ['demo', '-HEAD'],
  ])(
    'rejects unsafe charter/commit input %j, %j before invoking git',
    async (charterName, commit) => {
      const { getCharterAtCommit } = await history()
      git.execFileSync.mockClear()
      expect(getCharterAtCommit(charterName, commit)).toBeNull()
      expect(git.execFileSync).not.toHaveBeenCalled()
    }
  )

  it('rejects a charter read path outside the resolved git top-level before git show', async () => {
    const outsideRoot = path.join(root, 'different-repository')
    fs.mkdirSync(outsideRoot)
    fs.writeFileSync(path.join(outsideRoot, 'tracked'), 'outside')
    initGitRepo(outsideRoot)
    const { getCharterAtCommit } = await history()
    git.execFileSync.mockClear()
    git.execFileSync.mockImplementationOnce(() => `${outsideRoot}\n`)

    expect(getCharterAtCommit('demo', 'HEAD')).toBeNull()
    expect(git.execFileSync).toHaveBeenCalledTimes(1)
    expect(git.execFileSync.mock.calls[0]?.[1]).toEqual(
      expect.arrayContaining(['rev-parse', '--show-toplevel'])
    )
  })
})
