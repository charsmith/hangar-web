import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { getTeamsDir } from './runs'
import { resolveRunDir, assertSafeComponent } from './pathSafety'
import { exactHash, runGit, trustedRepoPath, cleanGitText } from './gitInspection'
import { readCommitManifest } from './commitManifest'
import type { CommitProvenance, CommitRecord, CommitContext, ChangeRecord, CommitState, WorktreeCommits, RunCommits, CommitListOptions, FlattenedCommit, PathDiagnostics, SafePathValue, CommitLocation } from '../types/commits'
export type { CommitProvenance, CommitRecord, ChangeRecord, CommitState, WorktreeCommits, RunCommits } from '../types/commits'

export const MAX_LIVE_COMMITS_PER_WORKTREE = 5_000
export const MAX_WORKTREE_ENTRIES = 100
export const MAX_WORKTREE_SUMMARY_COMMITS = 25
export const MAX_PAGE_ITEMS = 100
interface RecordValue { [key: string]: unknown }
const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value)
function normalizeChange(value: unknown): ChangeRecord | null {
  return isRecord(value) && typeof value.path === 'string' && typeof value.status === 'string' ? { path: cleanGitText(value.path, 1024), status: cleanGitText(value.status, 20) } : null
}
function normalizeCommit(value: unknown, provenance: CommitProvenance, source: 'delivered' | 'branch', timestamp: string | null = null): { hash: string; subject: string; provenance: CommitProvenance; source: 'delivered' | 'branch'; timestamp: string | null } | null {
  if (!isRecord(value) || !exactHash(value.hash) || typeof value.subject !== 'string') return null
  return { hash: value.hash, subject: cleanGitText(value.subject, 512), provenance, source, timestamp }
}
function safeValue(value: unknown): SafePathValue {
  if (typeof value !== 'string') return { value: null, reason: value === undefined ? 'missing' : 'invalid' }
  if (!value) return { value: null, reason: 'empty' }
  if (!path.isAbsolute(value)) return { value: null, reason: 'relative' }
  const trusted = trustedRepoPath(value)
  return trusted.value === null ? { value, reason: trusted.reason ?? 'untrusted' } : { value: trusted.value }
}
function displayValue(value: unknown): string | null { return typeof value === 'string' && value && path.isAbsolute(value) ? cleanGitText(value, 1024) : null }
function pathInfo(entry: RecordValue): { path: string | null; worktreePath: string | null; repoDir: string | null; pathDiagnostics: PathDiagnostics; inspectPath: string | null } {
  const worktreePresent = Object.prototype.hasOwnProperty.call(entry, 'worktreePath')
  const worktreePath = displayValue(entry.worktreePath); const legacyPath = displayValue(entry.path); const repoDir = displayValue(entry.repoDir)
  const chosen = worktreePresent ? worktreePath : legacyPath
  return { path: chosen, worktreePath, repoDir, pathDiagnostics: { path: safeValue(entry.path), worktreePath: safeValue(entry.worktreePath), repoDir: safeValue(entry.repoDir) }, inspectPath: worktreePresent ? trustedRepoPath(entry.worktreePath).value : trustedRepoPath(entry.path).value }
}
function evidenceRecord(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined
  const out: Record<string, unknown> = {}
  for (const key of ['status', 'reason', 'source', 'targetBranch', 'branch', 'base', 'targetHead', 'branchHead', 'commitCount', 'noChanges', 'verified', 'zeroCommitsVerified', 'statusPorcelain', 'deliveredAt'] as const) {
    const item = value[key]
    if (typeof item === 'string') out[key] = cleanGitText(item, 256)
    else if (typeof item === 'boolean' || (typeof item === 'number' && Number.isFinite(item))) out[key] = item
  }
  for (const key of ['deliveredCommits', 'containedCommits'] as const) if (Array.isArray(value[key])) out[key] = value[key].filter(exactHash).slice(0, MAX_LIVE_COMMITS_PER_WORKTREE)
  return Object.keys(out).length ? out : undefined
}
function persistedCommits(entry: RecordValue, mergeEvidence: RecordValue | undefined): { commits: CommitRecord[]; degraded: boolean; changes: ChangeRecord[] } {
  const values: Array<{ value: unknown; provenance: CommitProvenance; source: 'delivered' | 'branch' }> = []
  const delivered = Array.isArray(entry.deliveredCommits) ? entry.deliveredCommits : []
  const branch = Array.isArray(entry.commits) ? entry.commits : []
  values.push(...delivered.filter((value) => isRecord(value)).map((value) => ({ value, provenance: 'merged' as const, source: 'delivered' as const })))
  values.push(...branch.map((value) => ({ value, provenance: 'branch' as const, source: 'branch' as const })))
  const evidenceHashes = Array.isArray(mergeEvidence?.deliveredCommits) ? mergeEvidence.deliveredCommits.filter(exactHash) : []
  const degraded = values.some((item) => normalizeCommit(item.value, item.provenance, item.source) === null) || (Array.isArray(entry.commits) && entry.commits.length !== branch.length)
  const byHash = new Map<string, CommitRecord>()
  for (const item of values) {
    const normalized = normalizeCommit(item.value, item.provenance, item.source)
    if (!normalized) continue
    const key = normalized.hash.toLowerCase(); const evidenceMerged = evidenceHashes.some((hash) => hash.toLowerCase() === key)
    const provenance = evidenceMerged ? 'merged' : normalized.provenance
    const context: CommitContext = { source: normalized.source, provenance }
    const existing = byHash.get(key)
    if (existing) { if (provenance === 'merged') existing.provenance = 'merged'; if (!existing.contexts.some((candidate) => candidate.source === context.source && candidate.provenance === context.provenance)) existing.contexts.push(context); continue }
    byHash.set(key, { hash: normalized.hash, subject: normalized.subject, provenance, contexts: [context], timestamp: null })
  }
  const changes = Array.isArray(entry.changes) ? entry.changes.map(normalizeChange).filter((value): value is ChangeRecord => value !== null).slice(0, 500) : []
  return { commits: [...byHash.values()], degraded, changes }
}
function parseStatus(output: string): ChangeRecord[] {
  const records = output.includes('\0') ? output.split('\0').filter(Boolean) : output.split(/\r?\n/).filter(Boolean)
  return records.map((line) => ({ status: cleanGitText(line.slice(0, 2).trim() || '?', 20), path: cleanGitText(line.slice(3), 1024) })).slice(0, 500)
}
function gitTimestamp(value: string): string | null { const parsed = Date.parse(value); return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null }
async function legacyLiveSnapshot(worktree: string): Promise<{ commits: CommitRecord[]; changes: ChangeRecord[]; state: CommitState; truncated: boolean } | null> {
  try {
    const output = await runGit(worktree, ['log', '-n', '100', '--format=%H%x00%cI%x00%aI%x00%s', '--'])
    const commits: CommitRecord[] = []
    for (const record of output.split(/\r?\n/).filter(Boolean)) {
      const fields = record.includes('\0') ? record.split('\0') : record.split('\t')
      const [hash, committerDate, authorDate, ...subjectParts] = record.includes('\0') ? fields : [fields[0] ?? '', '', '', ...fields.slice(1)]
      const normalized = normalizeCommit({ hash, subject: subjectParts.join(record.includes('\0') ? '' : '\t') }, 'branch', 'branch', gitTimestamp(committerDate ?? '') ?? gitTimestamp(authorDate ?? ''))
      if (normalized) commits.push({ hash: normalized.hash, subject: normalized.subject, provenance: normalized.provenance, contexts: [{ source: normalized.source, provenance: normalized.provenance }], timestamp: normalized.timestamp })
    }
    const changes = parseStatus(await runGit(worktree, ['status', '--porcelain=v1', '--untracked-files=all', '-z', '--']))
    return { commits, changes, state: commits.length || changes.length ? 'ok' : 'empty', truncated: false }
  } catch { return null }
}
async function liveSnapshot(worktree: string, base: string): Promise<{ commits: CommitRecord[]; changes: ChangeRecord[]; state: CommitState; truncated: boolean } | null> {
  try {
    const logOutput = await runGit(worktree, ['log', '--format=%H%x09%cI%x09%aI%x09%s', '--max-count=5001', '--end-of-options', `${base}..HEAD`, '--'])
    const records = logOutput.split(/\r?\n/).filter(Boolean); const truncated = records.length > MAX_LIVE_COMMITS_PER_WORKTREE
    const commits: CommitRecord[] = []
    for (const record of records.slice(0, MAX_LIVE_COMMITS_PER_WORKTREE)) {
      const [hash, committerDate, authorDate, ...subjectParts] = record.split('\t')
      const normalized = normalizeCommit({ hash, subject: subjectParts.join('\t') }, 'branch', 'branch', gitTimestamp(committerDate ?? '') ?? gitTimestamp(authorDate ?? ''))
      if (normalized) commits.push({ hash: normalized.hash, subject: normalized.subject, provenance: normalized.provenance, contexts: [{ source: normalized.source, provenance: normalized.provenance }], timestamp: normalized.timestamp })
    }
    const changes = parseStatus(await runGit(worktree, ['status', '--porcelain=v1', '--untracked-files=all', '-z', '--']))
    return { commits, changes, state: truncated ? 'degraded' : commits.length || changes.length ? 'ok' : 'empty', truncated }
  } catch { return null }
}
interface Occurrence { commit: CommitRecord; worktreeIndex: number; worktree: WorktreeCommits; location: CommitLocation }
function sourceRank(source: 'live' | 'persisted'): number { return source === 'live' ? 1 : 0 }
function betterOccurrence(candidate: Occurrence, current: Occurrence): boolean {
  if (candidate.commit.provenance !== current.commit.provenance) return candidate.commit.provenance === 'merged'
  if (sourceRank(candidate.location.locationSource) !== sourceRank(current.location.locationSource)) return sourceRank(candidate.location.locationSource) > sourceRank(current.location.locationSource)
  const a = candidate.commit.timestamp ?? null; const b = current.commit.timestamp ?? null
  if ((a !== null) !== (b !== null)) return a !== null
  if (a !== null && b !== null && a !== b) return a > b
  return candidate.worktreeIndex < current.worktreeIndex
}
function activeManifest(value: unknown): boolean { return isRecord(value) && (value.status === 'running' || value.status === 'starting' || value.status === 'active') }
export async function getRunCommits(charter: string, run_id: string, options: CommitListOptions = {}): Promise<RunCommits> {
  assertSafeComponent(charter, 'charter'); assertSafeComponent(run_id, 'run id')
  const page = Number.isInteger(options.page) && (options.page ?? 1) > 0 ? Math.min(options.page ?? 1, 10000) : 1
  const page_size = Number.isInteger(options.page_size) && (options.page_size ?? 25) > 0 ? Math.min(options.page_size ?? 25, MAX_PAGE_ITEMS) : 25
  const runDir = resolveRunDir(getTeamsDir(), charter, run_id)
  const manifestPath = [path.join(runDir, 'session', 'manifest.json'), path.join(runDir, 'manifest.json')].find((value) => fs.existsSync(value))
  if (!manifestPath) throw Object.assign(new Error('Run not found'), { code: 'ENOENT' })
  const parsed = readCommitManifest(runDir, manifestPath)
  const entries = isRecord(parsed) && Array.isArray(parsed.worktrees) ? parsed.worktrees : []
  const active = activeManifest(parsed); const allWorktrees: WorktreeCommits[] = []; let anyDegraded = entries.length > MAX_WORKTREE_ENTRIES
  for (const rawEntry of entries.slice(0, MAX_WORKTREE_ENTRIES)) {
    if (!isRecord(rawEntry)) { anyDegraded = true; continue }
    const entry = rawEntry; const paths = pathInfo(entry); const mergeEvidence = evidenceRecord(entry.merge_evidence) ? entry.merge_evidence as RecordValue : undefined
    const persisted = persistedCommits(entry, mergeEvidence)
    const live = active && paths.inspectPath && exactHash(entry.base)
      ? await liveSnapshot(paths.inspectPath, entry.base)
      : !isRecord(parsed) || !Object.prototype.hasOwnProperty.call(parsed, 'status')
        ? (paths.inspectPath && !exactHash(entry.base) ? await legacyLiveSnapshot(paths.inspectPath) : null)
        : null
    const noChangesEvidence = evidenceRecord(entry.no_changes_evidence)
    const disposition = typeof entry.branch_disposition === 'string' ? cleanGitText(entry.branch_disposition, 128) : undefined
    const state: CommitState = live?.state ?? (noChangesEvidence !== undefined || disposition === 'no_changes' ? 'empty' : persisted.commits.length || persisted.changes.length ? (persisted.degraded ? 'degraded' : 'ok') : 'unavailable')
    const commits = live?.commits ?? persisted.commits
    const worktree: WorktreeCommits = { path: paths.path, worktreePath: paths.worktreePath, repoDir: paths.repoDir, pathDiagnostics: paths.pathDiagnostics, commits, changes: live?.changes ?? persisted.changes, state, source: live ? 'live' : 'persisted', ...(persisted.degraded || live?.truncated ? { degraded: true } : {}), ...(live?.truncated ? { truncated: true, truncationReason: 'history-cap' as const } : {}) }
    for (const key of ['kind', 'memberName', 'branch', 'base'] as const) if (typeof entry[key] === 'string') worktree[key] = cleanGitText(entry[key] as string, key === 'base' ? 64 : 256)
    if (disposition) worktree.branch_disposition = disposition
    if (mergeEvidence) worktree.merge_evidence = evidenceRecord(mergeEvidence)
    if (noChangesEvidence) worktree.no_changes_evidence = noChangesEvidence
    if (worktree.degraded || worktree.truncated) anyDegraded = true
    allWorktrees.push(worktree)
  }
  const grouped = new Map<string, Occurrence[]>()
  allWorktrees.forEach((worktree, worktreeIndex) => worktree.commits.forEach((commit) => {
    const location: CommitLocation = { worktreeIndex, path: worktree.path, repoDir: worktree.repoDir, locationSource: worktree.source ?? 'persisted', worktreeSource: worktree.source ?? 'persisted', provenance: commit.provenance, timestamp: commit.timestamp ?? null, ...(worktree.branch ? { branch: worktree.branch } : {}), ...(worktree.kind ? { kind: worktree.kind } : {}), ...(worktree.memberName ? { member: worktree.memberName } : {}) }
    const occurrence = { commit, worktreeIndex, worktree, location }; const key = commit.hash.toLowerCase(); const existing = grouped.get(key)
    if (existing) existing.push(occurrence); else grouped.set(key, [occurrence])
  }))
  const all: FlattenedCommit[] = [...grouped.values()].map((occurrences) => {
    const canonical = occurrences.reduce((best, occurrence) => betterOccurrence(occurrence, best) ? occurrence : best)
    const contexts = occurrences.flatMap((occurrence) => occurrence.commit.contexts).filter((context, index, values) => values.findIndex((item) => item.source === context.source && item.provenance === context.provenance) === index)
    return { ...canonical.commit, contexts, timestamp: canonical.commit.timestamp ?? null, worktreeIndex: canonical.worktreeIndex, worktreePath: canonical.worktree.worktreePath, worktreeSource: canonical.worktree.source ?? 'persisted', locations: occurrences.map((occurrence) => occurrence.location) }
  }).sort((a, b) => { if ((a.timestamp !== null) !== (b.timestamp !== null)) return a.timestamp !== null ? -1 : 1; if (a.timestamp && b.timestamp && a.timestamp !== b.timestamp) return a.timestamp > b.timestamp ? -1 : 1; return a.hash.toLowerCase().localeCompare(b.hash.toLowerCase()) || a.worktreeIndex - b.worktreeIndex })
  const boundedWorktrees = allWorktrees.map((item) => ({ ...item, commits: item.commits.slice(0, MAX_WORKTREE_SUMMARY_COMMITS), ...(item.commits.length > MAX_WORKTREE_SUMMARY_COMMITS ? { degraded: true, truncated: true, truncationReason: item.truncationReason ?? 'response-cap' as const } : {}) }))
  if (allWorktrees.some((item) => item.commits.length > MAX_WORKTREE_SUMMARY_COMMITS)) anyDegraded = true
  const start = (page - 1) * page_size; const truncated = anyDegraded
  return { charter, run_id, worktrees: boundedWorktrees, status: truncated ? 'truncated' : 'complete', items: all.slice(start, start + page_size), total: all.length, page, page_size, ...(anyDegraded ? { degraded: true } : {}), ...(truncated ? { truncated: true } : {}), ...(allWorktrees.some((item) => item.truncationReason === 'history-cap') ? { historyTruncated: true } : {}) }
}
