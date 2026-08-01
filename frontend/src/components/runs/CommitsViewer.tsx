'use client'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useCommitDetail } from '@/lib/api'
import type { WorktreeCommits } from '@/lib/types/commits'
import { CommitDetailViewer } from './CommitDetailViewer'
export interface CommitsViewerProps { worktrees: WorktreeCommits[]; charter: string; runId: string; isLoading: boolean; error?: unknown; isValidating?: boolean; isStale?: boolean }
export function CommitsViewer({ worktrees, charter, runId, isLoading, error, isValidating, isStale }: CommitsViewerProps): React.ReactElement {
  const params = useSearchParams(); const selected = params.get('commit'); const indexRaw = params.get('worktree'); const index = indexRaw !== null && /^\d+$/.test(indexRaw) ? Number(indexRaw) : null
  const detailState = useCommitDetail(charter, runId, selected, index)
  const back = (): void => { const next = new URLSearchParams(params.toString()); next.delete('commit'); next.delete('worktree'); window.history.pushState({}, '', `?${next.toString()}`); window.dispatchEvent(new PopStateEvent('popstate')) }
  if (selected && index !== null) return <CommitDetailViewer detail={detailState.data} isLoading={detailState.isLoading} error={detailState.error} onBack={back} />
  if (isLoading) return <div aria-busy="true" className="mt-4 h-32 animate-pulse rounded-lg bg-[oklch(0.16_0.01_250)]" />
  if (error) return <div role="alert" className="mt-4 rounded-lg border border-red-900 p-4 text-sm">Unable to load commits. Please retry.</div>
  if (!worktrees.length) return <h2 className="mt-4 text-lg">No worktree recorded</h2>
  return <div className="mt-4 space-y-4">{isValidating || isStale ? <p className="text-xs text-blue-300">Refreshing commit data…</p> : null}{worktrees.map((wt, i) => <section key={`${wt.path}-${i}`} className="rounded-lg border border-[oklch(0.25_0.01_250)] p-4"><h2 className="text-lg">Commits {wt.branch ? <span className="text-sm">({wt.branch})</span> : null}</h2>{wt.state === 'unavailable' ? <p className="mt-2 text-sm">Commit history unavailable.</p> : wt.state === 'empty' || !wt.commits.length ? <p className="mt-2 text-sm">No commits or changes.</p> : <ul className="mt-2 list-disc pl-5">{wt.commits.map((commit) => <li key={`${commit.hash}-${commit.provenance}`}><Link href={`?tab=commits&commit=${encodeURIComponent(commit.hash)}&worktree=${i}`} className="font-mono text-xs underline" title={commit.hash}>{commit.hash}</Link> <span>{commit.subject}</span> <span className="text-xs uppercase">{commit.provenance}</span></li>)}</ul>}{wt.changes?.length ? <ul aria-label="Changed files" className="mt-3 list-disc pl-5">{wt.changes.map((change) => <li key={`${change.status}-${change.path}`} className="font-mono text-xs">{change.path}</li>)}</ul> : null}</section>)}</div>
}
