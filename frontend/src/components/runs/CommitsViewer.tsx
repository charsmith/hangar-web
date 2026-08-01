'use client'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useCommitDetail } from '@/lib/api'
import type { RunCommits, WorktreeCommits } from '@/lib/types/commits'
import { CommitDetailViewer } from './CommitDetailViewer'
export interface CommitsViewerProps { commits?: RunCommits; worktrees?: WorktreeCommits[]; charter: string; runId: string; isLoading: boolean; error?: unknown; isValidating?: boolean; isActive?: boolean; isStale?: boolean }
function pageUrl(params: URLSearchParams, page: number, pageSize: number): string {
  const next = new URLSearchParams(params.toString()); next.set('tab', 'commits'); next.set('page', String(page)); next.set('page_size', String(pageSize)); return `?${next.toString()}`
}
export function CommitsViewer({ commits, worktrees = [], charter, runId, isLoading, error, isValidating, isActive, isStale }: CommitsViewerProps): React.ReactElement {
  const params = useSearchParams(); const selected = params.get('commit'); const indexRaw = params.get('worktree'); const index = indexRaw !== null && /^\d+$/.test(indexRaw) ? Number(indexRaw) : null
  const detailState = useCommitDetail(charter, runId, selected, index)
  const back = (): void => { const next = new URLSearchParams(params.toString()); next.delete('commit'); next.delete('worktree'); window.history.pushState({}, '', `?${next.toString()}`); window.dispatchEvent(new PopStateEvent('popstate')) }
  if (selected && index !== null) return <CommitDetailViewer detail={detailState.data} isLoading={detailState.isLoading} error={detailState.error} onBack={back} />
  if (isLoading) return <div aria-busy="true" className="mt-4 h-32 animate-pulse rounded-lg bg-[oklch(0.16_0.01_250)]" />
  if (error) return <div role="alert" className="mt-4 rounded-lg border border-red-900 p-4 text-sm">Unable to load commits. Please retry.</div>
  const snapshot = commits?.worktrees ?? worktrees
  const items = commits?.items ?? snapshot.flatMap((wt, worktreeIndex) => wt.commits.map((commit) => ({ ...commit, worktreeIndex, worktreePath: wt.worktreePath ?? wt.path, worktreeSource: wt.source ?? 'persisted' as const })))
  const total = commits?.total ?? items.length; const page = commits?.page ?? (Number(params.get('page') ?? 1) || 1); const pageSize = commits?.page_size ?? (Number(params.get('page_size') ?? 25) || 25); const pages = Math.max(1, Math.ceil(total / pageSize)); const statusActive = isActive === true || (isActive === undefined && isStale === true)
  if (!snapshot.length && !items.length) return <h2 className="mt-4 text-lg">No worktree recorded</h2>
  return <div className="mt-4 space-y-4">
    {statusActive && isValidating ? <p role="status" className="text-xs text-blue-300">Refreshing commit data…</p> : null}
    {items.length ? <section aria-label="Commit list" className="rounded-lg border border-[oklch(0.25_0.01_250)] p-4">
      <ul className="space-y-2">{items.map((commit) => { const hrefParams = new URLSearchParams(params.toString()); hrefParams.set('tab', 'commits'); hrefParams.set('commit', commit.hash); hrefParams.set('worktree', String(commit.worktreeIndex)); hrefParams.set('page', String(page)); hrefParams.set('page_size', String(pageSize)); return <li key={`${commit.worktreeIndex}-${commit.hash.toLowerCase()}`}><Link href={`?${hrefParams.toString()}`} className="font-mono text-xs underline" title={commit.hash}>{commit.hash}</Link> <span>{commit.subject}</span> <span className="text-xs uppercase">{commit.provenance}</span></li> })}</ul>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm" aria-label="Commit pagination">{([['First page', 1, page <= 1, '«'], ['Previous page', Math.max(1, page - 1), page <= 1, '‹'], ['Next page', Math.min(pages, page + 1), page >= pages, '›'], ['Last page', pages, page >= pages, '»']] as const).map(([label, target, disabled, text]) => <button key={label} type="button" aria-label={label} disabled={disabled} onClick={() => { const url = pageUrl(params, target, pageSize); window.history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')) }}>{text}</button>)}<span>Page {page} of {pages} · Showing {total ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)}` : '0'} of {total}</span><label>Page size <select aria-label="Page size" value={pageSize} onChange={(event) => { const url = pageUrl(params, 1, Number(event.target.value)); window.history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')) }}><option value="10">10</option><option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label></div>
    </section> : null}
    <section aria-label="Compatibility worktree snapshots" className="space-y-4"><h2 className="text-lg">Commits</h2>{snapshot.map((wt, i) => <article key={`${wt.path ?? 'worktree'}-${i}`} className="rounded-lg border border-[oklch(0.25_0.01_250)] p-4"><h2 className="text-lg">Worktree {i + 1} {wt.branch ? <span className="text-sm">({wt.branch})</span> : null}</h2>{wt.state === 'unavailable' ? <p className="mt-2 text-sm">Commit history unavailable.</p> : wt.state === 'empty' || !wt.commits.length ? <p className="mt-2 text-sm">No commits or changes.</p> : <p className="mt-2 text-sm">{wt.commits.length} commit{wt.commits.length === 1 ? '' : 's'} in compatibility snapshot</p>}{wt.changes?.length ? <ul aria-label="Changed files" className="mt-3 list-disc pl-5">{wt.changes.map((change) => <li key={`${change.status}-${change.path}`} className="font-mono text-xs">{change.path}</li>)}</ul> : null}</article>)}</section>
  </div>
}
