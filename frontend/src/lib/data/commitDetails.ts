import 'server-only'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { getTeamsDir } from './runs'
import { resolveRunDir, assertSafeComponent } from './pathSafety'
import type { CommitDetail, CommitDetailEnvelope, CommitFile, CommitFileDetail, CommitHeader, CommitProvenance, DiffLine, ChangeRecord } from '../types/commits'

interface Dict { [key: string]: unknown }
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v)
const hashOk = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{40,64}$/i.test(v)
const clean = (v: string, max = 65536): string => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max)
const safeText = (v: unknown): string | null => typeof v === 'string' ? clean(v, 4096) : null
function invalid(message: string): Error { return Object.assign(new Error(message), { code: 'EINVAL' }) }
function persistedHeader(v: Dict, sha: string, provenance: CommitProvenance): CommitHeader {
  const subject = typeof v.subject === 'string' ? clean(v.subject, 4096).split('\n')[0] : ''
  const message = typeof v.message === 'string' ? clean(v.message) : subject
  return { sha, shortSha: sha.slice(0, 8), subject, message, provenance, status: typeof v.status === 'string' ? v.status : 'unknown', authorName: safeText(v.authorName), authorEmail: safeText(v.authorEmail), authoredAt: safeText(v.authoredAt), committerName: safeText(v.committerName), committerEmail: safeText(v.committerEmail), committedAt: safeText(v.committedAt) }
}
function runGit(worktree: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => execFile('git', ['-C', worktree, ...args], { shell: false, timeout: 1500, maxBuffer: 256 * 1024 }, (error, stdout) => error ? reject(new Error('Git command failed')) : resolve(String(stdout))))
}
function trusted(value: string): string | null {
  if (!path.isAbsolute(value)) return null
  const roots = (process.env.HANGAR_TRUSTED_REPO_ROOTS ?? '').split(path.delimiter).filter(Boolean)
  try { const real = fs.realpathSync(value); if (!fs.statSync(real).isDirectory()) return null; if (!roots.some((r) => { const rr = fs.realpathSync(r); const rel = path.relative(rr, real); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)) })) return null; return path.resolve(value) } catch { return null }
}
function change(v: unknown): ChangeRecord | null { return isDict(v) && typeof v.path === 'string' && typeof v.status === 'string' ? { path: clean(v.path, 4096), status: clean(v.status, 20) } : null }
function records(entry: Dict): Array<{ hash: string; provenance: CommitProvenance; raw: Dict }> {
  const out: Array<{ hash: string; provenance: CommitProvenance; raw: Dict }> = []
  for (const [key, provenance] of [['deliveredCommits', 'merged'], ['commits', 'branch']] as const) for (const item of Array.isArray(entry[key]) ? entry[key] : []) if (isDict(item) && hashOk(item.hash)) out.push({ hash: item.hash, provenance, raw: item })
  return out
}
function parseHeader(output: string, sha: string, provenance: CommitProvenance): CommitHeader {
  const p = output.split('\0'); const date = (x: string | undefined): string | null => x && !Number.isNaN(Date.parse(x)) ? x : null
  const email = (x: string | undefined): string | null => x && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) ? clean(x) : null
  const message = clean(p[7] ?? ''); return { sha, shortSha: sha.slice(0, 8), subject: message.split('\n')[0] ?? '', message, provenance, status: 'unknown', authorName: safeText(p[1]), authorEmail: email(p[2]), authoredAt: date(p[3]), committerName: safeText(p[4]), committerEmail: email(p[5]), committedAt: date(p[6]) }
}
function parseFiles(output: string): CommitFile[] {
  const files: CommitFile[] = []
  for (const line of output.split(/\r?\n/).filter(Boolean)) { const p = line.split('\t'); if (p[0].startsWith('R') && p.length >= 3) files.push({ oldPath: clean(p[1]), path: clean(p[2]), status: 'renamed', additions: 0, deletions: 0, binary: false }); else if (p.length >= 4) { const binary = p[1] === '-' || p[2] === '-'; files.push({ path: clean(p[3]), status: p[0] === 'A' ? 'added' : p[0] === 'D' ? 'deleted' : p[0] === 'M' ? 'modified' : 'unknown', additions: binary ? 0 : Number(p[1]) || 0, deletions: binary ? 0 : Number(p[2]) || 0, binary }) } } return files
}
function parseDiff(output: string, files: CommitFile[]): CommitFileDetail[] {
  const groups = new Map<string, DiffLine[]>(); let current = '' ; let old = 0; let neu = 0
  for (const raw of output.split(/\r?\n/)) { if (!raw) continue; if (raw.startsWith('diff --git ')) { const m = raw.match(/ b\/(.+)$/); current = m?.[1] ?? ''; groups.set(current, []) ; groups.get(current)!.push({ kind: 'file-header', text: clean(raw) }); continue } const lines = groups.get(current); if (!lines) continue; if (raw.startsWith('@@')) { const m = raw.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/); old = Number(m?.[1] ?? 0); neu = Number(m?.[2] ?? 0); lines.push({ kind: 'hunk', text: clean(raw) }); continue } const c = raw[0]; const text = clean(raw.slice(1)); if (c === '+') { lines.push({ kind: 'addition', text, newLine: neu++ }) } else if (c === '-') { lines.push({ kind: 'deletion', text, oldLine: old++ }) } else if (c === ' ') { lines.push({ kind: 'context', text, oldLine: old++, newLine: neu++ }) } else lines.push({ kind: 'meta', text: clean(raw) }) }
  const mapped = files.map((file) => ({ file, lines: groups.get(file.path) ?? [], ...(groups.has(file.path) ? {} : { diffText: file.binary ? 'Binary files differ' : undefined }) }))
  return mapped.sort((a, b) => Number(b.lines.length > 0) - Number(a.lines.length > 0))
}
export async function getCommitDetail(charter: string, run_id: string, sha: string, worktreeIndex: number): Promise<CommitDetailEnvelope> {
  assertSafeComponent(charter, 'charter'); assertSafeComponent(run_id, 'run id'); if (!hashOk(sha)) throw invalid('Invalid commit hash'); if (!Number.isInteger(worktreeIndex) || worktreeIndex < 0 || worktreeIndex > 10000) throw invalid('Invalid worktree index')
  const runDir = resolveRunDir(getTeamsDir(), charter, run_id); const manifest = [path.join(runDir, 'session', 'manifest.json'), path.join(runDir, 'manifest.json')].find(fs.existsSync); if (!manifest) throw Object.assign(new Error('Run not found'), { code: 'ENOENT' }); const parsed: unknown = JSON.parse(fs.readFileSync(manifest, 'utf8')); const entries = isDict(parsed) && Array.isArray(parsed.worktrees) ? parsed.worktrees : []; if (worktreeIndex >= entries.length || !isDict(entries[worktreeIndex])) throw invalid('Invalid worktree index'); const entry = entries[worktreeIndex] as Dict; const found = records(entry).find((r) => r.hash.toLowerCase() === sha.toLowerCase()); if (!found) return { state: 'missing-commit', source: 'none', message: 'Commit not found' }
  const header = persistedHeader(found.raw, sha, found.provenance); const wt = typeof entry.worktreePath === 'string' ? entry.worktreePath : typeof entry.path === 'string' ? entry.path : ''; const livePath = trusted(wt); if (!livePath) return { state: 'persisted-only', source: 'persisted', message: 'Diff unavailable; trusted worktree is unavailable', header, charter, run_id, worktreeIndex }
  try { const gitHeader = parseHeader(await runGit(livePath, ['show', '-s', '--format=%H%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B', sha, '--']), sha, found.provenance); const files = parseFiles(await runGit(livePath, ['diff-tree', '--no-commit-id', '--name-status', '--numstat', '-r', '-M', sha, '--'])); const details = parseDiff(await runGit(livePath, ['show', '--no-ext-diff', '--format=', '--unified=3', '--find-renames', sha, '--']), files); const status = (await runGit(livePath, ['status', '--porcelain=v1', '--untracked-files=all', '--'])).split(/\r?\n/).filter(Boolean).map((l) => change({ status: l.slice(0, 2).trim() || '?', path: l.slice(3) })).filter((x): x is ChangeRecord => x !== null); const summary = { filesChanged: files.length, additions: files.reduce((n, f) => n + f.additions, 0), deletions: files.reduce((n, f) => n + f.deletions, 0), binaryFiles: files.filter((f) => f.binary).length, renamedFiles: files.filter((f) => f.status === 'renamed').length }; const detail: CommitDetail = { charter, run_id, worktreeIndex, worktreePath: wt, source: 'live', header: { ...gitHeader, status: files[0]?.status ?? 'unknown' }, summary, files: details, uncommittedChanges: status }; return { ...detail, state: files.length ? 'ok' : 'empty' } } catch { return { state: 'persisted-only', source: 'persisted', message: 'Diff unavailable; Git is unavailable', header, charter, run_id, worktreeIndex } }
}
