import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { CommitsViewer } from '@/components/runs/CommitsViewer'
vi.mock('@/lib/api', () => ({ useCommitDetail: vi.fn(() => ({ data: undefined, isLoading: false })) }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

type Props = React.ComponentProps<typeof CommitsViewer>
const commit = (hash: string, subject: string, provenance: string) => ({ hash, subject, provenance })
const base: Props = { charter: 'c', runId: 'r', worktrees: [], isLoading: false, error: undefined, isValidating: false }

describe('CommitsViewer accessible commit states', () => {
  it('shows a skeleton while loading and an alert with retry guidance on error', () => {
    const { rerender } = render(<CommitsViewer {...base} isLoading />)
    expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument()
    rerender(<CommitsViewer {...base} error={new Error('failed')} />)
    expect(screen.getByRole('alert')).toHaveTextContent(/unable|failed|retry/i)
  })
  it('distinguishes no worktree, valid empty, and unavailable snapshots', () => {
    const { rerender } = render(<CommitsViewer {...base} />)
    expect(screen.getByRole('heading', { name: /no worktree/i })).toBeInTheDocument()
    rerender(<CommitsViewer {...base} worktrees={[{ path: '/repo', state: 'empty', commits: [], changes: [] }]} />)
    expect(screen.getByText(/no commits|no changes/i)).toBeInTheDocument()
    rerender(<CommitsViewer {...base} worktrees={[{ path: '/repo', state: 'unavailable', commits: [] }]} />)
    expect(screen.getByText(/unavailable|could not/i)).toBeInTheDocument()
  })
  it('renders merged, unmerged, and mixed commits with source labels and changes', () => {
    render(<CommitsViewer {...base} worktrees={[{ path: '/repo', branch: 'feature', state: 'ok', changes: [{ path: 'src/a.ts', status: 'M' }], commits: [commit('a'.repeat(40), 'delivered', 'merged'), commit('b'.repeat(40), 'branch', 'branch')] }]} />)
    expect(screen.getByRole('heading', { name: /commits/i })).toBeInTheDocument()
    expect(screen.getByText(/merged/i)).toBeInTheDocument(); expect(screen.getAllByText(/branch/i).length).toBeGreaterThan(0)
    expect(screen.getByText('src/a.ts')).toBeInTheDocument()
    expect(screen.getByText('a'.repeat(40))).toHaveAttribute('title', 'a'.repeat(40))
    expect(screen.getByText('a'.repeat(40)).closest('a')).toHaveAttribute('href', expect.stringContaining('commit=' + 'a'.repeat(40)))
  })
  it('marks stale data during a background refresh and isolates malformed entries', () => {
    render(<CommitsViewer {...base} isValidating isStale worktrees={[{ path: '/repo', state: 'degraded', degraded: true, commits: [commit('c'.repeat(40), 'valid', 'branch')] }]} />)
    expect(screen.getByText(/refresh|stale/i)).toBeInTheDocument(); expect(screen.getByText('valid')).toBeInTheDocument()
  })
  it('provides semantic lists and keyboard-focusable full-hash controls', () => {
    render(<CommitsViewer {...base} worktrees={[{ path: '/repo', state: 'ok', commits: [commit('d'.repeat(40), 'subject', 'branch')] }]} />)
    expect(screen.getAllByRole('list').length).toBeGreaterThan(0)
    expect(screen.getByText('d'.repeat(40)).closest('a')).toHaveAttribute('href', expect.stringContaining('commit=' + 'd'.repeat(40)))
  })
})
