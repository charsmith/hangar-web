import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { getTeamsDir } from './runs'
import { resolveRunDir, assertSafeComponent } from './pathSafety'
import { readCommitManifest } from './commitManifest'
import { exactHash, runGit, trustedRepoPath, cleanGitText } from './gitInspection'
import type { CommitDetail, CommitDetailEnvelope, CommitFile, CommitFileDetail, CommitHeader, CommitProvenance, DiffLine, ChangeRecord, PathDiagnostics, PersistedCommitSnapshotV1, FilePatchState } from '../types/commits'

export const MAX_COMMIT_SNAPSHOT_BYTES = 10 * 1024 * 1024
export const MAX_COMMIT_SNAPSHOT_FILES = 500
export const MAX_COMMIT_PATCH_BYTES = 256 * 1024
interface Dict { [key: string]: unknown }
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v)
const invalid = (message: string): Error => Object.assign(new Error(message), { code: 'EINVAL' })
const safeText = (value: unknown, max = 4096): string | null => typeof value === 'string' ? cleanGitText(value, max) : null
function persistedRecords(entry: Dict): Array<{ hash: string; provenance: CommitProvenance; raw: Dict; source: 'delivered' | 'branch' }> {
  const out: Array<{ hash: string; provenance: CommitProvenance; raw: Dict; source: 'delivered' | 'branch' }> = []
  const mergeEvidence = isDict(entry.merge_evidence) ? entry.merge_evidence : undefined
  const deliveredHashes = new Set(Array.isArray(mergeEvidence?.deliveredCommits) ? mergeEvidence.deliveredCommits.filter(exactHash).map((hash) => hash.toLowerCase()) : [])
  const sources: Array<['deliveredCommits' | 'commits', CommitProvenance, 'delivered' | 'branch']> = [['deliveredCommits', 'merged', 'delivered'], ['commits', 'branch', 'branch']]
  for (const [key, defaultProvenance, source] of sources) {
    for (const item of Array.isArray(entry[key]) ? entry[key] : []) {
      if (!isDict(item) || !exactHash(item.hash)) continue
      const provenance = defaultProvenance === 'merged' || deliveredHashes.has(item.hash.toLowerCase()) ? 'merged' : 'branch'
      out.push({ hash: item.hash, provenance, raw: item, source })
    }
  }
  return out
}
function selectedRecord(entry: Dict, sha: string): { hash: string; provenance: CommitProvenance; raw: Dict; source: 'delivered' | 'branch' } | null {
  const matching = persistedRecords(entry).filter((record) => record.hash.toLowerCase() === sha.toLowerCase())
  if (!matching.length) return null
  return { ...(matching.find((record) => record.provenance === 'merged') ?? matching[0]) }
}
function headerFromPersisted(value: Dict, sha: string, provenance: CommitProvenance): CommitHeader {
  const subject = typeof value.subject === 'string' ? cleanGitText(value.subject, 4096).split('\n')[0] ?? '' : ''
  return { sha, shortSha: sha.slice(0, 8), subject, message: typeof value.message === 'string' ? cleanGitText(value.message) : subject, provenance, status: typeof value.status === 'string' ? cleanGitText(value.status, 32) : 'unknown', authorName: safeText(value.authorName), authorEmail: safeText(value.authorEmail), authoredAt: safeText(value.authoredAt), committerName: safeText(value.committerName), committerEmail: safeText(value.committerEmail), committedAt: safeText(value.committedAt) }
}
function validEmail(value: string | undefined): string | null { return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? cleanGitText(value, 320) : null }
function validDate(value: string | undefined): string | null { return value && !Number.isNaN(Date.parse(value)) ? cleanGitText(value, 80) : null }
function parseHeader(output: string, sha: string, provenance: CommitProvenance): CommitHeader {
  const fields = output.split('\0'); const message = cleanGitText(fields[7] ?? '')
  return { sha, shortSha: sha.slice(0, 8), subject: message.split('\n')[0] ?? '', message, provenance, status: 'unknown', authorName: safeText(fields[1]), authorEmail: validEmail(fields[2]), authoredAt: validDate(fields[3]), committerName: safeText(fields[4]), committerEmail: validEmail(fields[5]), committedAt: validDate(fields[6]) }
}
function fileId(file: Omit<CommitFile, 'id'>): string { return createHash('sha256').update(JSON.stringify([file.path, file.oldPath ?? null, file.status, file.binary, file.additions, file.deletions])).digest('hex').slice(0, 24) }
function withId(file: Omit<CommitFile, 'id'>): CommitFile { return { ...file, id: fileId(file) } }
function parseFiles(output: string): CommitFile[] {
  const files: CommitFile[] = []
  const records = output.includes('\0') ? output.split('\0').filter(Boolean) : output.split(/\r?\n/).filter(Boolean)
  for (const record of records) {
    const p = record.split('\t'); const statusCode = p[0] ?? ''
    if (/^R\d*$/.test(statusCode) && p.length >= 3) { files.push(withId({ oldPath: cleanGitText(p[1], 4096), path: cleanGitText(p[2], 4096), status: 'renamed', additions: 0, deletions: 0, binary: false })); continue }
    if (p.length >= 4) { const binary = p[1] === '-' || p[2] === '-'; files.push(withId({ path: cleanGitText(p.slice(3).join('\t'), 4096), status: statusCode === 'A' ? 'added' : statusCode === 'D' ? 'deleted' : statusCode === 'M' ? 'modified' : 'unknown', additions: binary ? 0 : Number(p[1]) || 0, deletions: binary ? 0 : Number(p[2]) || 0, binary })); continue }
    if (p.length >= 3 && p[1] === '-' && p[2] === '-') files.push(withId({ path: cleanGitText(p.slice(2).join('\t'), 4096), status: 'unknown', additions: 0, deletions: 0, binary: true }))
  }
  return files
}
function parseDiff(output: string, files: CommitFile[]): CommitFileDetail[] {
  const groups = new Map<string, DiffLine[]>(); let current = ''; let old = 0; let neu = 0
  for (const raw of output.split(/\r?\n/)) {
    if (!raw) continue
    if (raw.startsWith('diff --git ')) { const match = raw.match(/ b\/(.*)$/); current = cleanGitText(match?.[1] ?? ''); groups.set(current, []); groups.get(current)!.push({ kind: 'file-header', text: cleanGitText(raw) }); continue }
    const lines = groups.get(current); if (!lines) continue
    if (raw.startsWith('@@')) { const match = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/); old = Number(match?.[1] ?? 0); neu = Number(match?.[2] ?? 0); lines.push({ kind: 'hunk', text: cleanGitText(raw) }); continue }
    const prefix = raw[0]; const text = cleanGitText(raw.slice(1))
    if (prefix === '+') lines.push({ kind: 'addition', text, newLine: neu++ }); else if (prefix === '-') lines.push({ kind: 'deletion', text, oldLine: old++ }); else if (prefix === ' ') lines.push({ kind: 'context', text, oldLine: old++, newLine: neu++ }); else lines.push({ kind: 'meta', text: cleanGitText(raw) })
  }
  return files.map((file) => ({ file, lines: groups.get(file.path) ?? [], ...(groups.has(file.path) ? {} : { diffText: file.binary ? 'Binary files differ' : undefined }) })).sort((a, b) => b.lines.length - a.lines.length)
}
function parseChanges(output: string): ChangeRecord[] {
  const records = output.includes('\0') ? output.split('\0').filter(Boolean) : output.split(/\r?\n/).filter(Boolean)
  return records.map((line) => ({ status: cleanGitText(line.slice(0, 2), 20).trim() || '?', path: cleanGitText(line.slice(3), 4096) }))
}
function diagnostics(entry: Dict): PathDiagnostics {
  const safe = (value: unknown): { value: string | null; reason?: string } => { if (typeof value !== 'string') return { value: null, reason: value === undefined ? 'missing' : 'invalid' }; if (!value) return { value: null, reason: 'empty' }; if (!path.isAbsolute(value)) return { value: null, reason: 'relative' }; const inspected = trustedRepoPath(value); return inspected.value ? { value } : { value: null, reason: inspected.reason ?? 'untrusted' } }
  return { path: safe(entry.path), worktreePath: safe(entry.worktreePath), repoDir: safe(entry.repoDir) }
}
function displayPaths(entry: Dict): { path: string | null; worktreePath: string | null; repoDir: string | null; pathDiagnostics: PathDiagnostics } {
  const display = (value: unknown): string | null => { if (typeof value !== 'string' || !value) return null; return trustedRepoPath(value).value ? value : null }
  const explicit = Object.prototype.hasOwnProperty.call(entry, 'worktreePath'); const worktreePath = display(entry.worktreePath); const legacyPath = display(entry.path); const repoDir = display(entry.repoDir)
  return { path: explicit ? worktreePath : legacyPath, worktreePath, repoDir, pathDiagnostics: diagnostics(entry) }
}
function candidatePaths(entries: Dict[], selected: Dict): Array<{ path: string; source: 'worktree' | 'repo' | 'target-repo' }> {
  const candidates: Array<{ path: string; source: 'worktree' | 'repo' | 'target-repo' }> = []
  const add = (value: unknown, source: 'worktree' | 'repo' | 'target-repo'): void => {
    const trusted = trustedRepoPath(value)
    if (trusted.value && !candidates.some((candidate) => candidate.path === trusted.value)) candidates.push({ path: trusted.value, source })
  }
  const explicit = Object.prototype.hasOwnProperty.call(selected, 'worktreePath')
  if (explicit) {
    if (trustedRepoPath(selected.worktreePath).value) add(selected.worktreePath, 'worktree')
    else if (typeof selected.worktreePath !== 'string' || !path.isAbsolute(selected.worktreePath)) return candidates
  } else add(selected.path, 'worktree')
  add(selected.repoDir, 'repo')
  for (const entry of entries) if (entry.kind === 'target' || entry.role === 'target' || entry.target === true) { add(entry.repoDir, 'target-repo'); break }
  return candidates
}

function nonnegative(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 }
function validSnapshot(value: unknown, requestedHash: string): value is PersistedCommitSnapshotV1 {
  if (!isDict(value) || value.schemaVersion !== 1 || !exactHash(value.hash) || value.hash.toLowerCase() !== requestedHash.toLowerCase() || typeof value.capturedAt !== 'string' || !Number.isFinite(Date.parse(value.capturedAt)) || !isDict(value.header) || !isDict(value.summary) || !Array.isArray(value.files) || value.files.length > MAX_COMMIT_SNAPSHOT_FILES) return false
  const header = value.header; const summary = value.summary
  if (!['subject','message'].every((key) => typeof header[key] === 'string') || !['authorName','authorEmail','authoredAt','committerName','committerEmail','committedAt'].every((key) => header[key] === null || typeof header[key] === 'string')) return false
  const counters = ['filesChanged','additions','deletions','binaryFiles','renamedFiles','filesOmitted','filesNotListed']
  if (!counters.every((key) => nonnegative(summary[key]))) return false
  const filesChanged = summary.filesChanged as number
  const filesNotListed = summary.filesNotListed as number
  const summaryAdditions = summary.additions as number
  const summaryDeletions = summary.deletions as number
  const summaryBinaryFiles = summary.binaryFiles as number
  const summaryRenamedFiles = summary.renamedFiles as number
  if (filesNotListed > filesChanged || filesChanged !== value.files.length + filesNotListed) return false
  if (value.diffState !== 'complete' && value.diffState !== 'partial') return false
  let additions = 0; let deletions = 0; let binaries = 0; let renamed = 0; let omitted = 0; let partial = filesNotListed > 0
  for (const file of value.files) {
    if (!isDict(file) || typeof file.path !== 'string' || !file.path || file.path.length > 4096 || (file.oldPath !== undefined && (typeof file.oldPath !== 'string' || file.oldPath.length > 4096)) || typeof file.status !== 'string' || file.status.length > 64 || !nonnegative(file.additions) || !nonnegative(file.deletions) || typeof file.binary !== 'boolean' || !['complete','truncated','omitted','binary','empty'].includes(String(file.patchState))) return false
    const patchState = file.patchState as FilePatchState
    if (patchState === 'complete' || patchState === 'truncated') {
      if (typeof file.patch !== 'string' || !file.patch.startsWith('diff --git ') || Buffer.byteLength(file.patch, 'utf8') > MAX_COMMIT_PATCH_BYTES || file.binary) return false
      if (patchState === 'truncated') partial = true
    } else if (Object.prototype.hasOwnProperty.call(file, 'patch')) return false
    if ((patchState === 'binary') !== file.binary) return false
    if (patchState === 'empty' && (file.additions !== 0 || file.deletions !== 0 || file.binary)) return false
    if (patchState === 'omitted') { omitted++; partial = true }
    additions += file.additions; deletions += file.deletions; if (file.binary) binaries++; if (file.status === 'renamed') renamed++
  }
  if (summary.filesOmitted !== omitted) return false
  if (filesNotListed === 0 ? (summaryAdditions !== additions || summaryDeletions !== deletions || summaryBinaryFiles !== binaries || summaryRenamedFiles !== renamed) : (summaryAdditions < additions || summaryDeletions < deletions || summaryBinaryFiles < binaries || summaryRenamedFiles < renamed)) return false
  return value.diffState === (partial ? 'partial' : 'complete')
}
function readSnapshot(runDir: string, sha: string): PersistedCommitSnapshotV1 | null {
  const components = ['session', 'commit-details', 'v1', `${sha.toLowerCase()}.json`]
  let current = runDir
  try {
    for (const component of components) {
      current = path.join(current, component)
      const stat = fs.lstatSync(current)
      if (stat.isSymbolicLink() || (component.endsWith('.json') ? !stat.isFile() : !stat.isDirectory())) return null
      if (component.endsWith('.json') && stat.size > MAX_COMMIT_SNAPSHOT_BYTES) return null
    }
    const runReal = fs.realpathSync(runDir); const artifactReal = fs.realpathSync(current)
    const relative = path.relative(runReal, artifactReal)
    if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) return null
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)
    const fd = fs.openSync(current, flags)
    try {
      const stat = fs.fstatSync(fd)
      if (!stat.isFile() || stat.size > MAX_COMMIT_SNAPSHOT_BYTES) return null
      const text = fs.readFileSync(fd, 'utf8')
      if (Buffer.byteLength(text, 'utf8') > MAX_COMMIT_SNAPSHOT_BYTES) return null
      const parsed: unknown = JSON.parse(text)
      return validSnapshot(parsed, sha) ? parsed : null
    } finally { fs.closeSync(fd) }
  } catch { return null }
}
function snapshotDetail(snapshot: PersistedCommitSnapshotV1, record: { hash: string; provenance: CommitProvenance }, charter: string, run_id: string, worktreeIndex: number, paths: ReturnType<typeof displayPaths>): CommitDetail {
  const h = snapshot.header
  const header: CommitHeader = { sha: record.hash, shortSha: record.hash.slice(0, 8), subject: cleanGitText(h.subject, 4096), message: cleanGitText(h.message, 65536), provenance: record.provenance, status: 'unknown', authorName: h.authorName, authorEmail: h.authorEmail, authoredAt: h.authoredAt, committerName: h.committerName, committerEmail: h.committerEmail, committedAt: h.committedAt }
  const files: CommitFileDetail[] = snapshot.files.map((saved) => {
    const bare: Omit<CommitFile, 'id'> = { path: cleanGitText(saved.path, 4096), ...(saved.oldPath ? { oldPath: cleanGitText(saved.oldPath, 4096) } : {}), status: cleanGitText(saved.status, 64), additions: saved.additions, deletions: saved.deletions, binary: saved.binary, patchState: saved.patchState }
    const file = withId(bare)
    if (saved.patch) { const parsed = parseDiff(saved.patch, [file])[0]; return { ...parsed, file } }
    return { file, lines: [], ...(saved.patchState === 'binary' ? { diffText: 'Binary files differ' } : {}) }
  })
  return { charter, run_id, worktreeIndex, worktreePath: paths.worktreePath, repoDir: paths.repoDir, path: paths.path, source: 'persisted', inspectionSource: 'snapshot', header, summary: { ...snapshot.summary }, files, uncommittedChanges: [], pathDiagnostics: paths.pathDiagnostics }
}
export async function getCommitDetail(charter: string, run_id: string, sha: string, worktreeIndex: number): Promise<CommitDetailEnvelope> {
  assertSafeComponent(charter, 'charter'); assertSafeComponent(run_id, 'run id'); if (!exactHash(sha)) throw invalid('Invalid commit hash'); if (!Number.isInteger(worktreeIndex) || worktreeIndex < 0 || worktreeIndex > 10000) throw invalid('Invalid worktree index')
  const runDir = resolveRunDir(getTeamsDir(), charter, run_id); const manifestPath = [path.join(runDir, 'session', 'manifest.json'), path.join(runDir, 'manifest.json')].find((p) => fs.existsSync(p)); if (!manifestPath) throw Object.assign(new Error('Run not found'), { code: 'ENOENT' })
  const parsed = readCommitManifest(runDir, manifestPath); const entries = isDict(parsed) && Array.isArray(parsed.worktrees) ? parsed.worktrees.filter(isDict) : []; if (worktreeIndex >= entries.length) throw invalid('Invalid worktree index')
  const entry = entries[worktreeIndex]; const record = selectedRecord(entry, sha); const paths = displayPaths(entry)
  if (!record) return { state: 'missing-commit', source: 'none', inspectionSource: 'persisted', message: 'Commit not found', worktreePath: paths.worktreePath, repoDir: paths.repoDir, path: paths.path, pathDiagnostics: paths.pathDiagnostics }
  const persistedHeader = headerFromPersisted(record.raw, sha, record.provenance); const candidates = candidatePaths(entries, entry)
  const savedDetail = (): CommitDetail | null => { const snapshot = readSnapshot(runDir, sha); return snapshot ? snapshotDetail(snapshot, record, charter, run_id, worktreeIndex, paths) : null }
  if (!candidates.length) {
    const saved = savedDetail()
    if (saved) return { ...saved, state: saved.files.length ? 'ok' : 'empty' }
    return { state: 'persisted-only', source: 'persisted', inspectionSource: 'persisted', message: 'Diff unavailable; trusted worktree is unavailable', header: persistedHeader, charter, run_id, worktreeIndex, worktreePath: paths.worktreePath, repoDir: paths.repoDir, path: paths.path, worktreePathDiagnostic: 'trusted worktree unavailable', pathDiagnostics: paths.pathDiagnostics }
  }
  for (const candidate of candidates) {
    try {
      const gitHeader = parseHeader(await runGit(candidate.path, ['show', '-s', '--format=%H%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B', '--end-of-options', sha, '--']), sha, record.provenance)
      const files = parseFiles(await runGit(candidate.path, ['diff-tree', '--no-commit-id', '--name-status', '--numstat', '-r', '-M', '-z', '--end-of-options', sha, '--']))
      const details = parseDiff(await runGit(candidate.path, ['show', '--no-ext-diff', '--no-textconv', '--format=', '--unified=3', '--find-renames', '--end-of-options', sha, '--']), files)
      const status = parseChanges(await runGit(candidate.path, ['status', '--porcelain=v1', '--untracked-files=all', '-z', '--']))
      const summary = { filesChanged: files.length, additions: files.reduce((n, file) => n + file.additions, 0), deletions: files.reduce((n, file) => n + file.deletions, 0), binaryFiles: files.filter((file) => file.binary).length, renamedFiles: files.filter((file) => file.status === 'renamed').length }
      const detail: CommitDetail = { charter, run_id, worktreeIndex, worktreePath: paths.worktreePath, repoDir: paths.repoDir, path: paths.path, source: 'live', inspectionSource: candidate.source, header: { ...gitHeader, status: files[0]?.status ?? 'unknown' }, summary, files: details, uncommittedChanges: status, pathDiagnostics: paths.pathDiagnostics }
      return { ...detail, state: files.length ? 'ok' : 'empty' }
    } catch { /* Try the next safe repository candidate, then return persisted data. */ }
  }
  const saved = savedDetail()
  if (saved) return { ...saved, state: saved.files.length ? 'ok' : 'empty' }
  return { state: 'persisted-only', source: 'persisted', inspectionSource: 'persisted', message: 'Diff unavailable; Git is unavailable', header: persistedHeader, charter, run_id, worktreeIndex, worktreePath: paths.worktreePath, repoDir: paths.repoDir, path: paths.path, worktreePathDiagnostic: 'Git inspection unavailable', pathDiagnostics: paths.pathDiagnostics }
}
