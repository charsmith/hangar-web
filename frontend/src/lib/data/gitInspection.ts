import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'

export interface SafeInspectionPath { value: string | null; reason?: string }

/** Validate a repository path without ever returning untrusted input to Git. */
export function trustedRepoPath(value: unknown): SafeInspectionPath {
  if (typeof value !== 'string') return { value: null, reason: 'invalid' }
  if (!value) return { value: null, reason: 'empty' }
  if (!path.isAbsolute(value)) return { value: null, reason: 'relative' }
  const roots = (process.env.HANGAR_TRUSTED_REPO_ROOTS ?? '').split(path.delimiter).filter(Boolean)
  if (!roots.length) return { value: null, reason: 'untrusted' }
  try {
    const real = fs.realpathSync(value)
    if (!fs.statSync(real).isDirectory()) return { value: null, reason: 'not-directory' }
    const contained = roots.some((root) => {
      if (!path.isAbsolute(root)) return false
      try {
        const rootReal = fs.realpathSync(root)
        const relative = path.relative(rootReal, real)
        return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
      } catch { return false }
    })
    if (!contained) return { value: null, reason: 'untrusted' }
    // Canonicalize the path used by -C. This prevents a symlink changing after validation.
    return { value: path.resolve(value) }
  } catch { return { value: null, reason: 'missing' } }
}

export interface GitExecOptions { timeout?: number; maxBuffer?: number }
export function runGit(worktree: string, args: readonly string[], options: GitExecOptions = {}): Promise<string> {
  const timeout = options.timeout ?? 1500
  const maxBuffer = options.maxBuffer ?? 256 * 1024
  return new Promise<string>((resolve, reject) => {
    execFile('git', ['-C', worktree, ...args], { shell: false, timeout, maxBuffer }, (error, stdout) => {
      if (error) { reject(new Error('Git inspection failed')); return }
      resolve(String(stdout))
    })
  })
}

export function exactHash(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)
}

export function cleanGitText(value: string, max = 65536): string {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max)
}
