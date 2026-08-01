import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { getTeamsDir } from './runs'
import { resolveRunDir, assertSafeComponent } from './pathSafety'
import { exactHash, runGit, trustedRepoPath, cleanGitText } from './gitInspection'
import type { CommitProvenance, CommitRecord, CommitContext, ChangeRecord, CommitState, WorktreeCommits, RunCommits, CommitListOptions, FlattenedCommit, PathDiagnostics, SafePathValue } from '../types/commits'
export type { CommitProvenance, CommitRecord, ChangeRecord, CommitState, WorktreeCommits, RunCommits } from '../types/commits'
interface RecordValue { [key: string]: unknown }
const isRecord = (v: unknown): v is RecordValue => typeof v === 'object' && v !== null && !Array.isArray(v)
function normalizeChange(v: unknown): ChangeRecord | null { return isRecord(v) && typeof v.path === 'string' && typeof v.status === 'string' ? { path: cleanGitText(v.path, 4096), status: cleanGitText(v.status, 20) } : null }
function normalizeCommit(v: unknown, provenance: CommitProvenance, source: 'delivered' | 'branch'): { hash: string; subject: string; provenance: CommitProvenance; source: 'delivered' | 'branch' } | null {
  if (!isRecord(v) || !exactHash(v.hash) || typeof v.subject !== 'string') return null
  return { hash: v.hash, subject: cleanGitText(v.subject, 4096), provenance, source }
}
function safeValue(value: unknown): SafePathValue {
  if (typeof value !== 'string') return { value: null, reason: value === undefined ? 'missing' : 'invalid' }
  if (!value) return { value: null, reason: 'empty' }
  if (!path.isAbsolute(value)) return { value: null, reason: 'relative' }
  return { value, ...(trustedRepoPath(value).value === null ? { reason: trustedRepoPath(value).reason ?? 'untrusted' } : {}) }
}
function pathInfo(entry: RecordValue): { path: string | null; worktreePath: string | null; repoDir: string | null; pathDiagnostics: PathDiagnostics; inspectPath: string | null } {
  const worktreePresent = Object.prototype.hasOwnProperty.call(entry, 'worktreePath')
  const worktreePath = typeof entry.worktreePath === 'string' && entry.worktreePath ? entry.worktreePath : null
  const legacyPath = typeof entry.path === 'string' && entry.path ? entry.path : null
  const repoDir = typeof entry.repoDir === 'string' && entry.repoDir ? entry.repoDir : null
  const chosen = worktreePresent ? worktreePath : legacyPath
  const diagnostics: PathDiagnostics = { path: safeValue(entry.path), worktreePath: safeValue(entry.worktreePath), repoDir: safeValue(entry.repoDir) }
  return { path: chosen, worktreePath, repoDir, pathDiagnostics: diagnostics, inspectPath: trustedRepoPath(chosen).value }
}
function persistedCommits(entry: RecordValue): { commits: CommitRecord[]; degraded: boolean; changes: ChangeRecord[] } {
  const values: Array<{ value: unknown; provenance: CommitProvenance; source: 'delivered' | 'branch' }> = []
  const delivered = Array.isArray(entry.deliveredCommits) ? entry.deliveredCommits : []
  const branch = Array.isArray(entry.commits) ? entry.commits : []
  values.push(...delivered.map((value) => ({ value, provenance: 'merged' as const, source: 'delivered' as const })))
  values.push(...branch.map((value) => ({ value, provenance: 'branch' as const, source: 'branch' as const })))
  const degraded = values.some((item) => normalizeCommit(item.value, item.provenance, item.source) === null)
  const byHash = new Map<string, { subject: string; contexts: CommitContext[]; provenance: CommitProvenance; hash: string }>()
  for (const item of values) {
    const normalized = normalizeCommit(item.value, item.provenance, item.source)
    if (!normalized) continue
    const key = normalized.hash.toLowerCase()
    const existing = byHash.get(key)
    const context = { source: normalized.source, provenance: normalized.provenance }
    if (existing) { if (!existing.contexts.some((c) => c.source === context.source && c.provenance === context.provenance)) existing.contexts.push(context); continue }
    byHash.set(key, { hash: normalized.hash, subject: normalized.subject, provenance: normalized.provenance, contexts: [context] })
  }
  const changes = Array.isArray(entry.changes) ? entry.changes.map(normalizeChange).filter((v): v is ChangeRecord => v !== null) : []
  return { commits: [...byHash.values()], degraded, changes }
}
function parseStatus(output: string): ChangeRecord[] {
  const records = output.includes('\0') ? output.split('\0').filter(Boolean) : output.split(/\r?\n/).filter(Boolean)
  return records.map((line) => ({ status: line.slice(0, 2).trim() || '?', path: cleanGitText(line.slice(3), 4096) }))
}
async function liveSnapshot(worktree: string): Promise<{ commits: CommitRecord[]; changes: ChangeRecord[]; state: CommitState } | null> {
  try {
    const logOutput = await runGit(worktree, ['log', '-n', '100', '--format=%H%x09%s', '--'])
    const candidates = logOutput.split(/\r?\n/).filter(Boolean).map((line) => { const [hash, ...subject] = line.split('\t'); return normalizeCommit({ hash, subject: subject.join('\t') }, 'branch', 'branch') }).filter((v): v is NonNullable<typeof v> => v !== null)
    const commits = candidates.map((item) => ({ hash: item.hash, subject: item.subject, provenance: item.provenance, contexts: [{ source: item.source, provenance: item.provenance }] }))
    const changes = parseStatus(await runGit(worktree, ['status', '--porcelain=v1', '--untracked-files=all', '-z', '--']))
    return { commits, changes, state: commits.length || changes.length ? 'ok' : 'empty' }
  } catch { return null }
}
export async function getRunCommits(charter: string, run_id: string, options: CommitListOptions = {}): Promise<RunCommits> {
  assertSafeComponent(charter, 'charter'); assertSafeComponent(run_id, 'run id')
  const page = options.page ?? 1; const page_size = options.page_size ?? 25
  const runDir = resolveRunDir(getTeamsDir(), charter, run_id)
  const manifestPath = [path.join(runDir, 'session', 'manifest.json'), path.join(runDir, 'manifest.json')].find((p) => fs.existsSync(p))
  if (!manifestPath) throw Object.assign(new Error('Run not found'), { code: 'ENOENT' })
  const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const entries = isRecord(parsed) && Array.isArray(parsed.worktrees) ? parsed.worktrees : []
  const worktrees: WorktreeCommits[] = []
  for (const entry of entries) {
    if (!isRecord(entry)) continue
    const paths = pathInfo(entry); const persisted = persistedCommits(entry); const live = paths.inspectPath ? await liveSnapshot(paths.inspectPath) : null
    const noChangesEvidence = isRecord(entry.no_changes_evidence) ? entry.no_changes_evidence : undefined
    const mergeEvidence = isRecord(entry.merge_evidence) ? entry.merge_evidence : undefined
    const disposition = typeof entry.branch_disposition === 'string' ? entry.branch_disposition : undefined
    const evidence = persisted.commits.length > 0 || persisted.changes.length > 0 || noChangesEvidence !== undefined || mergeEvidence !== undefined
    const state: CommitState = live?.state ?? (noChangesEvidence !== undefined || disposition === 'no_changes' ? 'empty' : evidence ? (persisted.degraded ? 'degraded' : 'ok') : 'unavailable')
    const normalized: WorktreeCommits = { path: paths.path, worktreePath: paths.worktreePath, repoDir: paths.repoDir, pathDiagnostics: paths.pathDiagnostics, commits: live?.commits ?? persisted.commits, changes: live?.changes ?? persisted.changes, state, source: live ? 'live' : 'persisted', ...(persisted.degraded ? { degraded: true } : {}) }
    for (const key of ['kind', 'memberName', 'branch', 'base', 'branch_disposition'] as const) if (typeof entry[key] === 'string') normalized[key] = entry[key]
    if (mergeEvidence) normalized.merge_evidence = mergeEvidence
    if (noChangesEvidence) normalized.no_changes_evidence = noChangesEvidence
    worktrees.push(normalized)
  }
  const all: FlattenedCommit[] = []
  const global = new Set<string>()
  worktrees.forEach((worktree, worktreeIndex) => worktree.commits.forEach((commit) => { const key = `${worktreeIndex}:${commit.hash.toLowerCase()}`; if (global.has(key)) return; global.add(key); all.push({ ...commit, worktreeIndex, worktreePath: worktree.worktreePath, worktreeSource: worktree.source ?? 'persisted' }) }))
  const start = (page - 1) * page_size
  return { charter, run_id, worktrees, status: 'complete', items: all.slice(start, start + page_size), total: all.length, page, page_size }
}
