import fs from 'fs'
import path from 'path'
import { describe, expect, it, vi } from 'vitest'
import { tempDir } from '../test-fs'

vi.mock('server-only', () => ({}))

describe('filesystem path safety contract', () => {
  it.each(['', '.', '..', '../escape', 'a/b', 'a\\b', '/absolute', '\\absolute', 'a\0b', '-leading'])(
    'rejects unsafe path component %j', async (value) => {
      const { assertSafeComponent } = await import('@/lib/data/pathSafety')
      expect(() => assertSafeComponent(value, 'run id')).toThrow()
    },
  )

  it('resolves ordinary components beneath the root', async () => {
    const { resolveContainedPath } = await import('@/lib/data/pathSafety')
    const root = tempDir()
    expect(resolveContainedPath(root, ['charter', 'run-1'])).toBe(path.join(root, 'charter', 'run-1'))
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('rejects symlinked run directories even when the link target is outside the root', async () => {
    const { resolveRunDir } = await import('@/lib/data/pathSafety')
    const root = tempDir(); const outside = tempDir()
    fs.mkdirSync(path.join(outside, 'real-run')); fs.mkdirSync(path.join(root, 'charter'))
    fs.symlinkSync(path.join(outside, 'real-run'), path.join(root, 'charter', 'run'))
    expect(() => resolveRunDir(root, 'charter', 'run')).toThrow()
    fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true })
  })

  it('rejects an existing symlink file that escapes the configured root', async () => {
    const { resolveExistingContainedPath } = await import('@/lib/data/pathSafety')
    const root = tempDir(); const outside = tempDir()
    fs.writeFileSync(path.join(outside, 'secret.md'), 'secret')
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'input.md'))
    expect(() => resolveExistingContainedPath(root, ['input.md'])).toThrow()
    fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true })
  })
})
