import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentType } from 'react'
import { CommitsViewer } from '@/components/runs/CommitsViewer'

vi.mock('@/lib/api', () => ({ useCommitDetail: vi.fn(() => ({ data: undefined, isLoading: false })) }))
const search = new URLSearchParams('tab=commits&page=3&page_size=10')
vi.mock('next/navigation', () => ({ useSearchParams: () => search }))

const Viewer = CommitsViewer as unknown as ComponentType<Record<string, unknown>>
const firstSha = 'a'.repeat(40)
const secondSha = 'b'.repeat(40)
const response = {
  charter: 'charter', run_id: 'run', status: 'complete',
  worktrees: [
    { path: '/repo', worktreePath: '/repo', repoDir: '/repo', state: 'ok', commits: [], changes: [] },
  ],
  items: [
    { hash: firstSha, subject: 'first page commit', provenance: 'merged', contexts: [{ source: 'delivered', provenance: 'merged' }], worktreeIndex: 0, worktreePath: '/repo', worktreeSource: 'persisted' },
    { hash: secondSha, subject: 'second page commit', provenance: 'branch', contexts: [{ source: 'branch', provenance: 'branch' }], worktreeIndex: 0, worktreePath: '/repo', worktreeSource: 'live' },
  ],
  total: 40, page: 3, page_size: 10,
}
const base = { charter: 'charter', runId: 'run', commits: response, worktrees: response.worktrees, isLoading: false, error: undefined }

beforeEach(() => vi.clearAllMocks())

describe('paged commits viewer regressions', () => {
  it('renders paged items with provenance and accessible previous/next controls', () => {
    render(<Viewer {...base} />)
    expect(screen.getByText('first page commit')).toBeInTheDocument()
    expect(screen.getByText(/merged/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /previous page/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: /next page/i })).toBeEnabled()
    expect(screen.getByText(/page 3 of 4|showing 21[–-]30/i)).toBeInTheDocument()
  })

  it('preserves tab, selected commit, worktree, page, and page_size in commit links', () => {
    render(<Viewer {...base} />)
    const first = screen.getByText(firstSha).closest('a')
    expect(first).toHaveAttribute('href', expect.stringContaining('tab=commits'))
    expect(first).toHaveAttribute('href', expect.stringContaining('commit=' + firstSha))
    expect(first).toHaveAttribute('href', expect.stringContaining('worktree=0'))
    expect(first).toHaveAttribute('href', expect.stringContaining('page=3'))
    expect(first).toHaveAttribute('href', expect.stringContaining('page_size=10'))
  })

  it('shows a subtle validation status only for active data and never for completed runs', () => {
    const { rerender } = render(<Viewer {...base} isValidating isActive />)
    expect(screen.getByText(/refreshing|updating/i)).toBeInTheDocument()
    rerender(<Viewer {...base} isValidating isActive={false} />)
    expect(screen.queryByText(/refreshing|updating/i)).not.toBeInTheDocument()
  })
})
