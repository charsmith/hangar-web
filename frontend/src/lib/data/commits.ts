import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { getTeamsDir } from './runs'
import { resolveRunDir, assertSafeComponent } from './pathSafety'
import { exactHash, runGit, trustedRepoPath, cleanGitText } from './gitInspection'
import type {
  CommitProvenance,
  CommitRecord,
  CommitContext,
  ChangeRecord,
  CommitState,
  WorktreeCommits,
  RunCommits,
  CommitListOptions,
  FlattenedCommit,
  PathDiagnostics,
  SafePathValue,
  CommitLocation,
} from '../types/commits'
export type { CommitProvenance, CommitRecord, ChangeRecord, CommitState, WorktreeCommits, RunCommits } from '../types/commits'

interface RecordValue { [key: string]: unknown }
const isRecord = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value)

function normalizeChange(value: unknown): ChangeRecord | null {
  return isRecord(value) && typeof value.path === 'string' && typeof value.status === 'string'
    ? { path: cleanGitText(value.path, 4096), status: cleanGitText(value.status, 20) }
    : null
}

function normalizeCommit(value: unknown, provenance: CommitProvenance, source: 'delivered' | 'branch', timestamp: string | null = null): { hash: string; subject: string; provenance: CommitProvenance; source: 'delivered' | 'branch'; timestamp: string | null } | null {
  if (!isRecord(value) || !exactHash(value.hash) || typeof value.subject !== 'string') return null
  return { hash: value.hash, subject: cleanGitText(value.subject, 4096), provenance, source, timestamp }
}

function safeValue(value: unknown): SafePathValue {
  if (typeof value !== 'string') return { value: null, reason: value === undefined ? 'missing' : 'invalid' }
  if (!value) return { value: null, reason: 'empty' }
  if (!path.isAbsolute(value)) return { value: null, reason: 'relative' }
  const trusted = trustedRepoPath(value)
  return trusted.value === null ? { value, reason: trusted.reason ?? 'untrusted' } : { value: trusted.value }
}
function displayValue(value: unknown): string | null {
  return typeof value === 'string' && value && path.isAbsolute(value) ? value : null
}

function pathInfo(entry: RecordValue): { path: string | null; worktreePath: string | null; repoDir: string | null; pathDiagnostics: PathDiagnostics; inspectPath: string | null } {
  const worktreePresent = Object.prototype.hasOwnProperty.call(entry, 'worktreePath')
  const worktreePath = displayValue(entry.worktreePath)
  const legacyPath = displayValue(entry.path)
  const repoDir = displayValue(entry.repoDir)
  const chosen = worktreePresent ? worktreePath : legacyPath
  return {
    path: chosen,
    worktreePath,
    repoDir,
    pathDiagnostics: { path: safeValue(entry.path), worktreePath: safeValue(entry.worktreePath), repoDir: safeValue(entry.repoDir) },
    inspectPath: trustedRepoPath(chosen).value,
  }
}

function persistedCommits(entry: RecordValue): { commits: CommitRecord[]; degraded: boolean; changes: ChangeRecord[] } {
  const values: Array<{ value: unknown; provenance: CommitProvenance; source: 'delivered' | 'branch' }> = []
  const delivered = Array.isArray(entry.deliveredCommits) ? entry.deliveredCommits : []
  const branch = Array.isArray(entry.commits) ? entry.commits : []
  values.push(...delivered.map((value) => ({ value, provenance: 'merged' as const, source: 'delivered' as const })))
  values.push(...branch.map((value) => ({ value, provenance: 'branch' as const, source: 'branch' as const })))
  const degraded = values.some((item) => normalizeCommit(item.value, item.provenance, item.source) === null)
  const byHash = new Map<string, CommitRecord>()
  for (const item of values) {
    const normalized = normalizeCommit(item.value, item.provenance, item.source)
    if (!normalized) continue
    const key = normalized.hash.toLowerCase()
    const context: CommitContext = { source: normalized.source, provenance: normalized.provenance }
    const existing = byHash.get(key)
    if (existing) {
      if (!existing.contexts.some((candidate) => candidate.source === context.source && candidate.provenance === context.provenance)) existing.contexts.push(context)
      continue
    }
    byHash.set(key, { hash: normalized.hash, subject: normalized.subject, provenance: normalized.provenance, contexts: [context], timestamp: null })
  }
  const changes = Array.isArray(entry.changes) ? entry.changes.map(normalizeChange).filter((value): value is ChangeRecord => value !== null) : []
  return { commits: [...byHash.values()], degraded, changes }
}

function parseStatus(output: string): ChangeRecord[] {
  const records = output.includes('\0') ? output.split('\0').filter(Boolean) : output.split(/\r?\n/).filter(Boolean)
  return records.map((line) => ({ status: line.slice(0, 2).trim() || '?', path: cleanGitText(line.slice(3), 4096) }))
}

function gitTimestamp(value: string): string | null {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}

async function liveSnapshot(worktree: string): Promise<{ commits: CommitRecord[]; changes: ChangeRecord[]; state: CommitState } | null> {
  try {
    const logOutput = await runGit(worktree, ['log', '-n', '100', '--format=%H%x00%cI%x00%aI%x00%s', '--'])
    const commits: CommitRecord[] = []
    for (const record of logOutput.split(/\r?\n/).filter(Boolean)) {
      const fields = record.includes('\0') ? record.split('\0') : record.split('\t')
      const [hash, committerDate, authorDate, subject] = record.includes('\0') ? fields : [fields[0], '', '', fields.slice(1).join('\t')]
      const normalized = normalizeCommit({ hash, subject }, 'branch', 'branch', gitTimestamp(committerDate ?? '') ?? gitTimestamp(authorDate ?? ''))
      if (normalized) commits.push({ hash: normalized.hash, subject: normalized.subject, provenance: normalized.provenance, contexts: [{ source: normalized.source, provenance: normalized.provenance }], timestamp: normalized.timestamp })
    }
    const changes = parseStatus(await runGit(worktree, ['status', '--porcelain=v1', '--untracked-files=all', '-z', '--']))
    return { commits, changes, state: commits.length || changes.length ? 'ok' : 'empty' }
  } catch {
    return null
  }
}

interface Occurrence { commit: CommitRecord; worktreeIndex: number; worktree: WorktreeCommits; location: CommitLocation }
function sourceRank(source: 'live' | 'persisted'): number { return source === 'live' ? 1 : 0 }
function betterOccurrence(candidate: Occurrence, current: Occurrence): boolean {
  if (candidate.commit.provenance !== current.commit.provenance) return candidate.commit.provenance === 'merged'
  if (sourceRank(candidate.location.locationSource) !== sourceRank(current.location.locationSource)) return sourceRank(candidate.location.locationSource) > sourceRank(current.location.locationSource)
  const candidateTime = candidate.commit.timestamp ?? null
  const currentTime = current.commit.timestamp ?? null
  if ((candidateTime !== null) !== (currentTime !== null)) return candidateTime !== null
  if (candidateTime !== null && currentTime !== null && candidateTime !== currentTime) return candidateTime > currentTime
  if (candidate.worktreeIndex !== current.worktreeIndex) return candidate.worktreeIndex < current.worktreeIndex
  return false
}

export async function getRunCommits(charter: string, run_id: string, options: CommitListOptions = {}): Promise<RunCommits> {
  assertSafeComponent(charter, 'charter')
  assertSafeComponent(run_id, 'run id')
  const page = options.page ?? 1
  const page_size = options.page_size ?? 25
  const runDir = resolveRunDir(getTeamsDir(), charter, run_id)
  const manifestPath = [path.join(runDir, 'session', 'manifest.json'), path.join(runDir, 'manifest.json')].find((value) => fs.existsSync(value))
  if (!manifestPath) throw Object.assign(new Error('Run not found'), { code: 'ENOENT' })
  const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  const entries = isRecord(parsed) && Array.isArray(parsed.worktrees) ? parsed.worktrees : []
  const worktrees: WorktreeCommits[] = []
  for (const entry of entries) {
    if (!isRecord(entry)) continue
    const paths = pathInfo(entry)
    const persisted = persistedCommits(entry)
    const live = paths.inspectPath ? await liveSnapshot(paths.inspectPath) : null
    const noChangesEvidence = isRecord(entry.no_changes_evidence) ? entry.no_changes_evidence : undefined
    const mergeEvidence = isRecord(entry.merge_evidence) ? entry.merge_evidence : undefined
    const disposition = typeof entry.branch_disposition === 'string' ? entry.branch_disposition : undefined
    const evidence = persisted.commits.length > 0 || persisted.changes.length > 0 || noChangesEvidence !== undefined || mergeEvidence !== undefined
    const state: CommitState = live?.state ?? (noChangesEvidence !== undefined || disposition === 'no_changes' ? 'empty' : evidence ? (persisted.degraded ? 'degraded' : 'ok') : 'unavailable')
    const normalized: WorktreeCommits = {
      path: paths.path,
      worktreePath: paths.worktreePath,
      repoDir: paths.repoDir,
      pathDiagnostics: paths.pathDiagnostics,
      commits: live?.commits ?? persisted.commits,
      changes: live?.changes ?? persisted.changes,
      state,
      source: live ? 'live' : 'persisted',
      ...(persisted.degraded ? { degraded: true } : {}),
    }
    for (const key of ['kind', 'memberName', 'branch', 'base', 'branch_disposition'] as const) if (typeof entry[key] === 'string') normalized[key] = entry[key]
    if (mergeEvidence) normalized.merge_evidence = mergeEvidence
    if (noChangesEvidence) normalized.no_changes_evidence = noChangesEvidence
    worktrees.push(normalized)
  }

  const grouped = new Map<string, Occurrence[]>()
  worktrees.forEach((worktree, worktreeIndex) => {
    worktree.commits.forEach((commit) => {
      const location: CommitLocation = {
        worktreeIndex,
        path: worktree.path,
        repoDir: worktree.repoDir,
        locationSource: worktree.source ?? 'persisted',
        worktreeSource: worktree.source ?? 'persisted',
        provenance: commit.provenance,
        timestamp: commit.timestamp ?? null,
        ...(worktree.branch ? { branch: worktree.branch } : {}),
        ...(worktree.kind ? { kind: worktree.kind } : {}),
        ...(worktree.memberName ? { member: worktree.memberName } : {}),
      }
      const occurrence: Occurrence = { commit, worktreeIndex, worktree, location }
      const key = commit.hash.toLowerCase()
      const existing = grouped.get(key)
      if (existing) existing.push(occurrence)
      else grouped.set(key, [occurrence])
    })
  })

  const all: FlattenedCommit[] = [...grouped.values()].map((occurrences) => {
    const canonical = occurrences.reduce((best, occurrence) => betterOccurrence(occurrence, best) ? occurrence : best)
    const contexts = occurrences.flatMap((occurrence) => occurrence.commit.contexts).filter((context, index, allContexts) => allContexts.findIndex((item) => item.source === context.source && item.provenance === context.provenance) === index)
    return {
      ...canonical.commit,
      contexts,
      timestamp: canonical.commit.timestamp ?? null,
      worktreeIndex: canonical.worktreeIndex,
      worktreePath: canonical.worktree.worktreePath,
      worktreeSource: canonical.worktree.source ?? 'persisted',
      locations: occurrences.map((occurrence) => occurrence.location),
    }
  }).sort((a, b) => {
    if ((a.timestamp !== null) !== (b.timestamp !== null)) return a.timestamp !== null ? -1 : 1
    if (a.timestamp !== null && b.timestamp !== null && a.timestamp !== b.timestamp) return a.timestamp > b.timestamp ? -1 : 1
    const hashOrder = a.hash.toLowerCase().localeCompare(b.hash.toLowerCase())
    if (hashOrder !== 0) return hashOrder
    return a.worktreeIndex - b.worktreeIndex
  })
  const start = (page - 1) * page_size
  return { charter, run_id, worktrees, status: 'complete', items: all.slice(start, start + page_size), total: all.length, page, page_size }
}
