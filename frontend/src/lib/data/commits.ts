import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { getTeamsDir } from './runs'
import { resolveRunDir, assertSafeComponent } from './pathSafety'
import type { CommitProvenance, CommitRecord, ChangeRecord, CommitState, WorktreeCommits, RunCommits } from '../types/commits'
export type { CommitProvenance, CommitRecord, ChangeRecord, CommitState, WorktreeCommits, RunCommits } from '../types/commits'
interface RecordValue { [key: string]: unknown }
const isRecord = (v: unknown): v is RecordValue => typeof v === 'object' && v !== null && !Array.isArray(v)
function validHash(v: unknown): v is string { return typeof v === 'string' && /^[0-9a-f]{40,64}$/i.test(v) }
function normalizeCommit(v: unknown, provenance: CommitProvenance): CommitRecord | null {
  if (!isRecord(v) || !validHash(v.hash) || typeof v.subject !== 'string') return null
  return { hash: v.hash, subject: v.subject, provenance }
}
function trustedWorktree(value: string): string | null {
  if (!path.isAbsolute(value)) return null
  const roots = (process.env.HANGAR_TRUSTED_REPO_ROOTS ?? '').split(path.delimiter).filter(Boolean)
  if (!roots.length) return null
  let real: string
  try { real = fs.realpathSync(value); if (!fs.statSync(real).isDirectory()) return null } catch { return null }
  if (!roots.some((root) => { try { const r = fs.realpathSync(root); const rel = path.relative(r, real); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)) } catch { return false } })) return null
  // Return the caller's absolute path after validating its resolved target. This preserves
  // the configured worktree spelling while retaining symlink/root checks above.
  return path.resolve(value)
}
function normalizeChange(value: unknown): ChangeRecord | null { return isRecord(value) && typeof value.path === 'string' && typeof value.status === 'string' ? { path: value.path, status: value.status } : null }
function optionalString(value: RecordValue, key: string): string | undefined {
  return typeof value[key] === 'string' ? value[key] : undefined
}
function optionalRecord(value: RecordValue, key: string): Record<string, unknown> | undefined {
  return isRecord(value[key]) ? value[key] : undefined
}
function persistedWorktree(value: RecordValue): { commits: CommitRecord[]; degraded: boolean; changes: ChangeRecord[] } {
  const delivered = Array.isArray(value.deliveredCommits) ? value.deliveredCommits : []
  const branch = Array.isArray(value.commits) ? value.commits : []
  const all = [...delivered.map((v) => normalizeCommit(v, 'merged')), ...branch.map((v) => normalizeCommit(v, 'branch'))]
  return { commits: all.filter((v): v is CommitRecord => v !== null), degraded: all.some((v) => v === null), changes: Array.isArray(value.changes) ? value.changes.map(normalizeChange).filter((v): v is ChangeRecord => v !== null) : [] }
}
async function runGit(worktree: string, args: string[]): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let settled = false
    const finish = (fn: (value: string) => void, value: string): void => { if (!settled) { settled = true; fn(value) } }
    const timer = setTimeout(() => { if (!settled) { settled = true; reject(new Error('Git command timed out')) } }, 1500)
    execFile('git', ['-C', worktree, ...args], { shell: false, timeout: 1500, maxBuffer: 256 * 1024 }, (error, stdout) => {
      clearTimeout(timer)
      if (error) { finish(reject, error.message); return }
      finish(resolve, String(stdout))
    })
  })
}
async function liveSnapshot(worktree: string): Promise<{ commits: CommitRecord[]; changes: ChangeRecord[]; state?: CommitState } | null> {
  try {
    const logOutput = await runGit(worktree, ['log', '-n', '100', '--format=%H%x09%s'])
    // JSON is retained as a compatibility read for older producers; production Git emits tabs.
    if (logOutput.trimStart().startsWith('{')) {
      const legacy: unknown = JSON.parse(logOutput)
      if (isRecord(legacy) && Array.isArray(legacy.commits)) {
        const commits = legacy.commits.map((v) => normalizeCommit(v, 'branch')).filter((v): v is CommitRecord => v !== null)
        const changes = Array.isArray(legacy.changes) ? legacy.changes.map(normalizeChange).filter((v): v is ChangeRecord => v !== null) : []
        return { commits, changes, state: commits.length || changes.length ? 'ok' : 'empty' }
      }
    }
    const commits = logOutput.split(/\r?\n/).filter(Boolean).map((line) => {
      const [hash, ...subject] = line.split('\t')
      return normalizeCommit({ hash, subject: subject.join('\t') }, 'branch')
    }).filter((v): v is CommitRecord => v !== null)
    const statusOutput = await runGit(worktree, ['status', '--porcelain=v1', '--untracked-files=all'])
    const changes = statusOutput.split(/\r?\n/).filter(Boolean).map((line): ChangeRecord => ({ status: line.slice(0, 2).trim() || '?', path: line.slice(3) }))
    return { commits, changes, state: commits.length || changes.length ? 'ok' : 'empty' }
  } catch { return null }
}
export async function getRunCommits(charter: string, run_id: string): Promise<RunCommits> {
  assertSafeComponent(charter, 'charter'); assertSafeComponent(run_id, 'run id')
  const runDir = resolveRunDir(getTeamsDir(), charter, run_id)
  const manifestPath = [path.join(runDir, 'session', 'manifest.json'), path.join(runDir, 'manifest.json')].find((p) => fs.existsSync(p))
  if (!manifestPath) throw Object.assign(new Error('Run not found'), { code: 'ENOENT' })
  const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const entries = isRecord(parsed) && Array.isArray(parsed.worktrees) ? parsed.worktrees : []
  const worktrees: WorktreeCommits[] = []
  for (const entry of entries) {
    if (!isRecord(entry)) continue
    // New Hangar manifests use worktreePath. Its presence is authoritative, even
    // when empty; never silently replace it with the legacy path or repoDir.
    const hasWorktreePath = Object.prototype.hasOwnProperty.call(entry, 'worktreePath')
    if (hasWorktreePath && typeof entry.worktreePath !== 'string') continue
    if (!hasWorktreePath && typeof entry.path !== 'string') continue
    const displayPath = hasWorktreePath ? entry.worktreePath as string : entry.path as string
    const persisted = persistedWorktree(entry)
    // repoDir is display metadata only. Git is queried exclusively against the
    // explicit worktree path after trusted-root validation.
    const safe = displayPath ? trustedWorktree(displayPath) : null
    const live = safe ? await liveSnapshot(safe) : null
    const noChangesEvidence = optionalRecord(entry, 'no_changes_evidence')
    const mergeEvidence = optionalRecord(entry, 'merge_evidence')
    const disposition = optionalString(entry, 'branch_disposition')
    const hasEvidence = persisted.commits.length > 0 || persisted.changes.length > 0 || noChangesEvidence !== undefined || mergeEvidence !== undefined
    const state: CommitState = live?.state ?? (noChangesEvidence !== undefined || disposition === 'no_changes' ? 'empty' : (hasEvidence ? (persisted.degraded ? 'degraded' : persisted.commits.length || persisted.changes.length ? 'ok' : 'empty') : 'unavailable'))
    const normalized: WorktreeCommits = {
      path: displayPath,
      commits: live ? live.commits : persisted.commits,
      changes: live ? live.changes : persisted.changes,
      state,
      source: live ? 'live' : 'persisted',
      ...(persisted.degraded ? { degraded: true } : {}),
    }
    for (const key of ['kind', 'memberName', 'worktreePath', 'repoDir', 'branch', 'base', 'branch_disposition'] as const) {
      const value = optionalString(entry, key)
      if (value !== undefined) normalized[key] = value
    }
    if (mergeEvidence !== undefined) normalized.merge_evidence = mergeEvidence
    if (noChangesEvidence !== undefined) normalized.no_changes_evidence = noChangesEvidence
    worktrees.push(normalized)
  }
  return { charter, run_id, worktrees, status: 'complete' }
}
