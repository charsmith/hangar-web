import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommitsViewer } from '@/components/runs/CommitsViewer'
import type { RunCommits, WorktreeCommits } from '@/lib/types/commits'

const useCommitDetail = vi.hoisted(() => vi.fn(() => ({ data: undefined, isLoading: false, error: undefined })))
vi.mock('@/lib/api', () => ({ useCommitDetail }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
const common = { charter: 'charter', runId: 'run', isLoading: false, isValidating: false }
beforeEach(() => useCommitDetail.mockClear())

function worktree(overrides: Partial<WorktreeCommits> = {}): WorktreeCommits {
  return { path: null, worktreePath: null, repoDir: null, pathDiagnostics: { path: { value: null }, worktreePath: { value: null }, repoDir: { value: null } }, commits: [], changes: [], state: 'ok', ...overrides }
}

describe('run commits list safety and provenance UI contract', () => {
  it('passes active-run state to commit detail loading so completed runs do not keep polling', () => {
    render(<CommitsViewer {...common} isActive={false} />)
    expect(useCommitDetail).toHaveBeenCalledWith('charter', 'run', null, null, false)
  })

  it('shows the exact capped-history notice and reports page counts only for the capped total', () => {
    const item = { hash: 'a'.repeat(40), subject: 'last capped commit', provenance: 'branch' as const, contexts: [], timestamp: null, worktreeIndex: 0, worktreePath: null, worktreeSource: 'live' as const, locations: [] }
    const result = { charter: 'charter', run_id: 'run', worktrees: [worktree({ source: 'live', degraded: true, truncated: true })], status: 'truncated', items: [item], total: 5000, page: 50, page_size: 100, degraded: true, truncated: true, historyTruncated: true } as unknown as RunCommits
    render(<CommitsViewer {...common} commits={result} />)
    expect(screen.getByText('Showing the first 5,000 commits in this worktree; the full history was not enumerated.')).toBeInTheDocument()
    expect(screen.getByText(/Page 50 of 50 · Showing 4,901–5,000 of 5,000/)).toBeInTheDocument()
  })

  it('uses the generic bounded-data notice rather than the history-cap notice for non-history truncation', () => {
    const item = { hash: 'b'.repeat(40), subject: 'retained commit', provenance: 'branch' as const, contexts: [], timestamp: null, worktreeIndex: 0, worktreePath: null, worktreeSource: 'persisted' as const, locations: [] }
    const result = {
      charter: 'charter', run_id: 'run',
      worktrees: Array.from({ length: 101 }, () => worktree({ degraded: true, truncated: true })),
      status: 'truncated', items: [item], total: 1, page: 1, page_size: 25, degraded: true, truncated: true,
    } as unknown as RunCommits
    render(<CommitsViewer {...common} commits={result} />)
    expect(screen.queryByText('Showing the first 5,000 commits in this worktree; the full history was not enumerated.')).not.toBeInTheDocument()
    expect(screen.getByText('Commit data was truncated or degraded to keep the response bounded.')).toBeInTheDocument()
  })

  it('groups uncommitted paths by worktree, labels them as unavailable, and never makes them commit links', () => {
    render(<CommitsViewer {...common} worktrees={[
      worktree({ kind: 'shared', memberName: 'worker-a', branch: 'feature/a', changes: [{ status: 'M', path: 'src/one.ts' }] }),
      worktree({ kind: 'shared', memberName: 'worker-b', branch: 'feature/b', changes: [{ status: '??', path: 'scratch/two.ts' }] }),
    ]} />)
    expect(screen.getAllByText(/uncommitted — diff not available/i)).toHaveLength(2)
    expect(screen.getByText('src/one.ts')).toBeInTheDocument()
    expect(screen.getByText('scratch/two.ts')).toBeInTheDocument()
    expect(screen.getByText('src/one.ts').closest('a')).toBeNull()
    expect(screen.getByText('scratch/two.ts').closest('a')).toBeNull()
  })

  it('shows whether commit locations are live or saved without changing commit navigation', () => {
    const record = { hash: 'a'.repeat(40), subject: 'inspect this', provenance: 'merged' as const, contexts: [], timestamp: null, worktreeIndex: 0, worktreePath: null, worktreeSource: 'persisted' as const, locations: [{ worktreeIndex: 0, path: null, repoDir: null, locationSource: 'persisted' as const, worktreeSource: 'persisted' as const, provenance: 'merged' as const, timestamp: null }] }
    const commits = { worktrees: [], items: [record], total: 1, page: 1, page_size: 25, status: 'complete' } as unknown as RunCommits
    render(<CommitsViewer {...common} commits={commits} />)
    expect(screen.getByText(/Worktree 1 · persisted/i)).toBeInTheDocument()
    expect(screen.getByText(record.hash).closest('a')).toHaveAttribute('href', expect.stringContaining(`commit=${record.hash}`))
  })

  it('keeps the loading placeholder as a skeleton rather than showing a spinner', () => {
    const { container } = render(<CommitsViewer {...common} isLoading />)
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
  })
})
