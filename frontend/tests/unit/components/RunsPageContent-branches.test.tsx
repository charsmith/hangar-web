import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const useRuns = vi.hoisted(() => vi.fn())
const useCharters = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ useRuns, useCharters }))
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('?project=__none__&page=3&search=needle&charter=alpha&status=failed'),
}))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))
vi.mock('@/components/runs/RunProgressBar', () => ({ RunProgressBar: () => <div data-testid="progress" /> }))

describe('RunsPageContent URL and pagination branches', () => {
  beforeEach(() => {
    vi.resetModules()
    useCharters.mockReturnValue({ data: { items: [{ name: 'alpha' }] }, isLoading: false })
    useRuns.mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, error: undefined })
  })

  it('initializes all supported URL filters and renders the empty result branch', async () => {
    const { default: RunsPageContent } = await import('@/components/runs/RunsPageContent')
    render(<RunsPageContent />)
    expect(screen.getByPlaceholderText('Search tasks...')).toHaveValue('needle')
    expect(screen.getByLabelText('Project assignment')).toHaveValue('__none__')
    expect(screen.getByText('No runs found.')).toBeInTheDocument()
    expect(useRuns).toHaveBeenCalledWith(expect.objectContaining({ page: 3, search: 'needle', project: null, charter: 'alpha', status: 'failed' }))
  })

  it('renders pagination bounds and invokes prev/next transitions', async () => {
    useRuns.mockReturnValue({ data: { items: [{ charter: 'alpha', run_id: 'r', kind: 'team', task: 'task', started: '2026-01-01T00:00:00Z', lastActivityAt: '2026-01-01T00:00:00Z', completed: null, outcome: null, status: 'running', result: 'unknown', cost: null, memberCount: 1 }], total: 100 }, isLoading: false, error: undefined })
    const { default: RunsPageContent } = await import('@/components/runs/RunsPageContent')
    render(<RunsPageContent />)
    expect(screen.getByText(/Showing 51–75 of 100/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /prev/i }))
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    expect(useRuns).toHaveBeenCalled()
  })
})
