'use client'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useCommitDetail } from '@/lib/api'
import type { CommitLocation, FlattenedCommit, RunCommits, WorktreeCommits } from '@/lib/types/commits'
import { CommitDetailViewer } from './CommitDetailViewer'

export interface CommitsViewerProps { commits?: RunCommits; worktrees?: WorktreeCommits[]; charter: string; runId: string; isLoading: boolean; error?: unknown; isValidating?: boolean; isActive?: boolean; isStale?: boolean }
function pageUrl(params: URLSearchParams, page: number, pageSize: number): string { const next = new URLSearchParams(params.toString()); next.set('tab', 'commits'); next.set('page', String(page)); next.set('page_size', String(pageSize)); return `?${next.toString()}` }
function locationFor(worktree: WorktreeCommits, worktreeIndex: number, provenance: 'merged' | 'branch', timestamp: string | null): CommitLocation {
  return { worktreeIndex, path: worktree.path, repoDir: worktree.repoDir, locationSource: worktree.source ?? 'persisted', worktreeSource: worktree.source ?? 'persisted', provenance, timestamp, ...(worktree.branch ? { branch: worktree.branch } : {}), ...(worktree.kind ? { kind: worktree.kind } : {}), ...(worktree.memberName ? { member: worktree.memberName } : {}) }
}
function legacyItems(worktrees: WorktreeCommits[]): FlattenedCommit[] {
  const grouped = new Map<string, FlattenedCommit>()
  worktrees.forEach((worktree, worktreeIndex) => worktree.commits.forEach((commit) => {
    const key = commit.hash.toLowerCase()
    const location = locationFor(worktree, worktreeIndex, commit.provenance, commit.timestamp ?? null)
    const existing = grouped.get(key)
    if (existing) { existing.locations.push(location); return }
    grouped.set(key, { ...commit, timestamp: commit.timestamp ?? null, worktreeIndex, worktreePath: worktree.worktreePath ?? worktree.path, worktreeSource: worktree.source ?? 'persisted', locations: [location] })
  }))
  return [...grouped.values()]
}
function displayLocation(location: CommitLocation): string { return location.path ?? location.repoDir ?? `Worktree ${location.worktreeIndex + 1}` }

export function CommitsViewer({ commits, worktrees = [], charter, runId, isLoading, error, isValidating, isActive }: CommitsViewerProps): React.ReactElement {
  const params = useSearchParams(); const selected = params.get('commit'); const indexRaw = params.get('worktree'); const index = indexRaw !== null && /^\d+$/.test(indexRaw) ? Number(indexRaw) : null
  const detailState = useCommitDetail(charter, runId, selected, index)
  const back = (): void => { const next = new URLSearchParams(params.toString()); next.delete('commit'); next.delete('worktree'); window.history.pushState({}, '', `?${next.toString()}`); window.dispatchEvent(new PopStateEvent('popstate')) }
  if (selected && index !== null) return <CommitDetailViewer detail={detailState.data} isLoading={detailState.isLoading} error={detailState.error} onBack={back} />
  if (isLoading) return <div aria-busy="true" className="mt-4 h-32 animate-pulse rounded-lg bg-[oklch(0.16_0.01_250)]" />
  if (error) return <div role="alert" className="mt-4 rounded-lg border border-red-900 p-4 text-sm">Unable to load commits. Please retry.</div>
  const snapshot = commits?.worktrees ?? worktrees
  const items = commits?.items ?? legacyItems(snapshot)
  const total = commits?.total ?? items.length
  const page = commits?.page ?? (Number(params.get('page') ?? 1) || 1)
  const pageSize = commits?.page_size ?? (Number(params.get('page_size') ?? 25) || 25)
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (!snapshot.length && !items.length) return <h2 className="mt-4 text-lg">No worktree recorded</h2>
  const unavailable = snapshot.some((worktree) => worktree.state === 'unavailable')
  return <div className="mt-4 space-y-4">
    {isValidating && (isActive === true || isActive === undefined) ? <p role="status" className="text-xs text-blue-300">Refreshing commit data…</p> : null}
    {unavailable && !items.length ? <p className="text-sm text-slate-400">Commit history unavailable.</p> : null}
    {items.length ? <section aria-label="Commit list" className="rounded-lg border border-[oklch(0.25_0.01_250)] p-4"><h2 className="mb-3 text-lg">Commits</h2><ul className="space-y-3">{items.map((commit) => {
      const hrefParams = new URLSearchParams(params.toString()); hrefParams.set('tab', 'commits'); hrefParams.set('commit', commit.hash); hrefParams.set('worktree', String(commit.worktreeIndex)); hrefParams.set('page', String(page)); hrefParams.set('page_size', String(pageSize))
      return <li key={commit.hash.toLowerCase()} className="rounded border-b border-slate-800 pb-2 last:border-0"><div><Link href={`?${hrefParams.toString()}`} className="font-mono text-xs underline" title={commit.hash}>{commit.hash}</Link> <span>{commit.subject}</span> <span className="text-xs uppercase">{commit.provenance}</span></div><div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-400" aria-label="Commit locations">{commit.locations?.map((location, locationIndex) => <span key={`${location.worktreeIndex}-${locationIndex}`}>{displayLocation(location)} · {location.locationSource}</span>)}</div></li>
    })}</ul>{snapshot.flatMap((worktree) => worktree.changes ?? []).length ? <ul aria-label="Changed files" className="mt-3 list-disc pl-5">{snapshot.flatMap((worktree) => worktree.changes ?? []).map((change) => <li key={`${change.status}-${change.path}`} className="font-mono text-xs">{change.path}</li>)}</ul> : null}<div className="mt-4 flex flex-wrap items-center gap-2 text-sm" aria-label="Commit pagination">{([['First page', 1, page <= 1, '«'], ['Previous page', Math.max(1, page - 1), page <= 1, '‹'], ['Next page', Math.min(pages, page + 1), page >= pages, '›'], ['Last page', pages, page >= pages, '»']] as const).map(([label, target, disabled, text]) => <button key={label} type="button" aria-label={label} disabled={disabled} onClick={() => { const url = pageUrl(params, target, pageSize); window.history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')) }}>{text}</button>)}<span>Page {page} of {pages} · Showing {total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)}` : '0'} of {total}</span><label>Page size <select aria-label="Page size" value={pageSize} onChange={(event) => { const url = pageUrl(params, 1, Number(event.target.value)); window.history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')) }}><option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label></div></section> : <p className="text-sm text-slate-400">No commits recorded.</p>}
  </div>
}
