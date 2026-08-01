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
    rerender(<Viewer {...base} isValidating isActive={false} isStale />)
    expect(screen.queryByText(/refreshing|updating/i)).not.toBeInTheDocument()
  })

  it('renders one primary row per aggregate SHA with both location contexts and no compatibility cards', () => {
    const duplicate = {
      ...response,
      worktrees: [
        { ...response.worktrees[0], commits: [{ hash: firstSha, subject: 'compatibility one', provenance: 'merged', contexts: [{ source: 'delivered', provenance: 'merged' }] }] },
        { ...response.worktrees[0], commits: [{ hash: firstSha, subject: 'compatibility two', provenance: 'branch', contexts: [{ source: 'branch', provenance: 'branch' }] }] },
      ],
      items: [{ ...response.items[0], locations: [
        { worktreeIndex: 0, path: '/repo-one', repoDir: '/repo-one', locationSource: 'persisted', worktreeSource: 'persisted', provenance: 'merged', timestamp: null, branch: 'main', kind: 'target', member: 'planner' },
        { worktreeIndex: 1, path: '/repo-two', repoDir: '/repo-two', locationSource: 'live', worktreeSource: 'live', provenance: 'branch', timestamp: '2026-01-02T00:00:00Z', branch: 'feature', kind: 'agent', member: 'coder' },
      ] }], total: 1, page: 1, page_size: 25,
    }
    render(<Viewer {...base} commits={duplicate} worktrees={duplicate.worktrees} />)
    expect(screen.getAllByText(firstSha)).toHaveLength(1)
    expect(screen.getByText(/repo-one/)).toBeInTheDocument()
    expect(screen.getByText(/repo-two/)).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /compatibility/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/compatibility snapshot/i)).not.toBeInTheDocument()
  })

  it('deduplicates legacy worktree fallback rows when the paginated items envelope is absent', () => {
    const legacy = {
      ...base,
      commits: undefined,
      worktrees: [
        { ...response.worktrees[0], commits: [{ hash: firstSha, subject: 'same SHA', provenance: 'merged', contexts: [] }] },
        { ...response.worktrees[0], commits: [{ hash: firstSha.toUpperCase(), subject: 'same SHA', provenance: 'branch', contexts: [] }] },
      ],
    }
    render(<Viewer {...legacy} />)
    expect(screen.getAllByText(firstSha)).toHaveLength(1)
  })
})
