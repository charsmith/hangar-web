import React from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const useRuns = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ useRuns }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('@/components/runs/RunProgressBar', () => ({ RunProgressBar: (props: Record<string, unknown>) => <div data-testid="recent-progress" data-total={props.total} /> }))
vi.mock('@/components/ui/LiveRelativeTime', () => ({ LiveRelativeTime: ({ ts }: { ts: string }) => <time>{ts}</time> }))

function run(overrides: Record<string, unknown> = {}) {
  return {
    charter: 'charter', run_id: 'run-1', kind: 'team', task: 'A task', started: '2026-01-01T00:00:00Z',
    lastActivityAt: '2026-01-01T00:01:00Z', completed: null, outcome: null, status: 'running', result: 'unknown', cost: null,
    durationMs: 60_000, memberCount: 2, ...overrides,
  }
}

describe('RecentRunsTable branch behavior', () => {
  beforeEach(() => {
    vi.resetModules()
    useRuns.mockReset()
  })

  it('renders a filesystem error state', async () => {
    useRuns.mockReturnValue({ data: undefined, isLoading: false, error: new Error('offline') })
    const { RecentRunsTable } = await import('@/components/runs/RecentRunsTable')
    render(<RecentRunsTable />)
    expect(screen.getByText('Failed to load recent runs.')).toBeInTheDocument()
  })

  it('renders skeleton rows while data is loading', async () => {
    useRuns.mockReturnValue({ data: undefined, isLoading: true, error: undefined })
    const { RecentRunsTable } = await import('@/components/runs/RecentRunsTable')
    render(<RecentRunsTable />)
    expect(screen.getAllByRole('row')).toHaveLength(6)
  })

  it('renders the empty state after a successful empty response', async () => {
    useRuns.mockReturnValue({ data: { items: [] }, isLoading: false, error: undefined })
    const { RecentRunsTable } = await import('@/components/runs/RecentRunsTable')
    render(<RecentRunsTable />)
    expect(screen.getByText('No runs yet.')).toBeInTheDocument()
  })

  it('renders cost, project, progress, lifecycle, and duration variants', async () => {
    useRuns.mockReturnValue({
      data: { items: [
        run({ liveCost: 1.25, project: 'repo', taskProgress: { done: 1, total: 2, subtasks: [] }, durationBreakdown: { wallClockMs: 60_000, processingMs: 30_000, idleMs: 30_000, wallClockQuality: 'heuristic', processingQuality: 'heuristic', idleQuality: 'heuristic', wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger' } }),
        run({ run_id: 'run-2', status: 'completed', result: 'success', cost: 2.5, project: null, liveCost: undefined, taskProgress: undefined, durationMs: undefined, durationBreakdown: undefined }),
        run({ run_id: 'run-3', status: 'failed', result: 'failure', cost: null, project: 'repo', liveCost: undefined }),
      ] }, isLoading: false, error: undefined,
    })
    const { RecentRunsTable } = await import('@/components/runs/RecentRunsTable')
    render(<RecentRunsTable />)
    expect(screen.getByTestId('recent-progress')).toBeInTheDocument()
    expect(screen.getAllByText('repo')).toHaveLength(2)
    expect(screen.getByText('Unassigned')).toBeInTheDocument()
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Live cost so far: $1.25')).toBeInTheDocument()
    expect(screen.getByText('$2.50')).toBeInTheDocument()
  })
})
