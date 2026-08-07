import React, { Suspense } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  rawWindow: null as string | null,
  replace: vi.fn(),
  useStats: vi.fn(),
  useModelStats: vi.fn(),
  useRuns: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useSearchParams: () => ({ get: (key: string) => key === 'window' ? state.rawWindow : null, toString: () => state.rawWindow ? `project=hangar&window=${state.rawWindow}` : 'project=hangar' }),
  useRouter: () => ({ replace: state.replace }),
}))
vi.mock('@/lib/api', () => ({
  useStats: state.useStats,
  useModelStats: state.useModelStats,
  useRuns: state.useRuns,
}))
vi.mock('@/components/charts/RunsPerDayChart', () => ({ RunsPerDayChart: () => <div data-testid="runs-chart" /> }))
vi.mock('@/components/charts/CostPerDayChart', () => ({ CostPerDayChart: () => <div data-testid="cost-chart" /> }))
vi.mock('@/components/charts/RunsByCharterChart', () => ({ RunsByCharterChart: () => <div data-testid="charter-chart" /> }))
vi.mock('@/components/dashboard/ModelBreakdownSection', () => ({ ModelBreakdownSection: ({ window }: { window?: number | 'all' }) => <div data-testid="model-section">model {window ?? 14}</div> }))
vi.mock('@/components/runs/RecentRunsTable', () => ({ RecentRunsTable: () => <div data-testid="recent-runs">recent runs</div> }))

const stats = {
  totalRuns: 2,
  runsToday: 1,
  successRate: 100,
  totalCost: 2,
  activeRuns: 1,
  runsByDay: [{ date: '2026-07-20', total: 2, starting: 0, running: 1, suspended: 0, completed: 1, failed: 0, killed: 0, partial: 0, rejected: 0, success: 1, error: 0 }],
  costByDay: [{ date: '2026-07-20', cost: 2 }],
  runsByCharter: [{ charter: 'build', count: 2, successRate: 100 }],
}
const modelStats = { models: [], costByDay: [{ date: '2026-07-20', costs: [] }] }

beforeEach(() => {
  state.rawWindow = null
  state.replace.mockReset()
  state.useStats.mockReset().mockReturnValue({ data: stats, isLoading: false, error: undefined })
  state.useModelStats.mockReset().mockReturnValue({ data: modelStats, isLoading: false, error: undefined })
  state.useRuns.mockReset().mockReturnValue({ data: { items: [], total: 0 }, isLoading: false, error: undefined })
})

async function content() {
  return (await import('@/components/dashboard/DashboardContent')).DashboardContent as React.ComponentType
}

describe('dashboard server Suspense boundary', () => {
  it('wraps client dashboard content in Suspense with a dashboard skeleton fallback', async () => {
    const { default: DashboardPage } = await import('@/app/page')
    const element = DashboardPage()
    expect(element.type).toBe(Suspense)
    expect(element.props.children).toEqual(expect.anything())
    expect(element.props.fallback).toEqual(expect.objectContaining({ props: expect.objectContaining({ 'data-testid': 'dashboard-skeleton' }) }))
  })
})

describe('dashboard selected window and URL state', () => {
  it('defaults a missing URL window to fourteen days and uses it for both data hooks', async () => {
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(state.useStats).toHaveBeenCalledWith(14)
    expect(state.useModelStats).toHaveBeenCalledWith(14)
    expect(screen.getByRole('button', { name: /14d/i })).toHaveAttribute('aria-pressed', 'true')
  })

  it.each([['7', 7], ['14', 14], ['30', 30]] as const)('restores URL window=%s on reload', async (raw, selected) => {
    state.rawWindow = raw
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(state.useStats).toHaveBeenCalledWith(selected)
    expect(state.useModelStats).toHaveBeenCalledWith(selected)
    expect(screen.getByRole('button', { name: new RegExp(`${selected}d`, 'i') })).toHaveAttribute('aria-pressed', 'true')
  })

  it("restores window=all on reload, passes it to both hooks, and presses All Time", async () => {
    state.rawWindow = 'all'
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(state.useStats).toHaveBeenCalledWith('all')
    expect(state.useModelStats).toHaveBeenCalledWith('all')
    expect(screen.getByRole('button', { name: /all time/i })).toHaveAttribute('aria-pressed', 'true')
  })

  it('falls back from an invalid URL value without throwing or requesting an invalid key', async () => {
    state.rawWindow = 'wat'
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(state.useStats).toHaveBeenCalledWith(14)
    expect(state.useModelStats).toHaveBeenCalledWith(14)
    expect(screen.getByRole('button', { name: /14d/i })).toHaveAttribute('aria-pressed', 'true')
  })

  it('changes only window, preserves unrelated query parameters, and disables scroll on navigation', async () => {
    const DashboardContent = await content()
    render(<DashboardContent />)
    fireEvent.click(screen.getByRole('button', { name: /30d/i }))
    expect(state.replace).toHaveBeenCalledWith(expect.stringContaining('project=hangar'), { scroll: false })
    expect(state.replace).toHaveBeenCalledWith(expect.stringContaining('window=30'), { scroll: false })
  })

  it('selects All Time with its canonical URL while preserving unrelated query parameters', async () => {
    const DashboardContent = await content()
    render(<DashboardContent />)
    fireEvent.click(screen.getByRole('button', { name: /all time/i }))
    expect(state.replace).toHaveBeenCalledWith(expect.stringContaining('project=hangar'), { scroll: false })
    expect(state.replace).toHaveBeenCalledWith(expect.stringContaining('window=all'), { scroll: false })
  })

  it('Clear removes only window and returns to implicit fourteen-day selection', async () => {
    state.rawWindow = '30'
    const DashboardContent = await content()
    render(<DashboardContent />)
    fireEvent.click(screen.getByRole('button', { name: /clear/i }))
    expect(state.replace).toHaveBeenCalledWith(expect.stringContaining('project=hangar'), { scroll: false })
    expect(state.replace.mock.calls[0][0]).not.toContain('window=')
  })

  it('does not navigate when selecting the already active window', async () => {
    state.rawWindow = '14'
    const DashboardContent = await content()
    render(<DashboardContent />)
    fireEvent.click(screen.getByRole('button', { name: /14d/i }))
    expect(state.replace).not.toHaveBeenCalled()
  })

  it('does not navigate when selecting already active All Time', async () => {
    state.rawWindow = 'all'
    const DashboardContent = await content()
    render(<DashboardContent />)
    fireEvent.click(screen.getByRole('button', { name: /all time/i }))
    expect(state.replace).not.toHaveBeenCalled()
  })

  it('exposes accessible pressed state and keyboard activation for every window button', async () => {
    const DashboardContent = await content()
    render(<DashboardContent />)
    for (const name of [/7d/i, /14d/i, /30d/i, /all time/i]) {
      const button = screen.getByRole('button', { name })
      expect(button).toHaveAttribute('aria-pressed')
      fireEvent.keyDown(button, { key: 'Enter' })
      fireEvent.keyDown(button, { key: ' ' })
    }
    expect(state.replace).toHaveBeenCalled()
  })
})

describe('dashboard independent loading, errors, and zero states', () => {
  it('keeps Recent Runs visible while stats are loading', async () => {
    state.useStats.mockReturnValue({ data: undefined, isLoading: true, error: undefined })
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(screen.getByTestId('recent-runs')).toBeInTheDocument()
    expect(document.querySelectorAll('[aria-busy="true"], .animate-pulse').length).toBeGreaterThan(0)
  })

  it('keeps model section and Recent Runs visible when stats fails', async () => {
    state.useStats.mockReturnValue({ data: undefined, isLoading: false, error: new Error('stats') })
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(screen.getByRole('alert')).toHaveTextContent(/stats/i)
    expect(screen.getByTestId('model-section')).toBeInTheDocument()
    expect(screen.getByTestId('recent-runs')).toBeInTheDocument()
    expect(state.useRuns).toHaveBeenCalledWith({ page: 1, page_size: 10 })
  })

  it('keeps stats and Recent Runs visible when model data fails', async () => {
    state.useModelStats.mockReturnValue({ data: undefined, isLoading: false, error: new Error('models') })
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(screen.getByText('Total runs')).toBeInTheDocument()
    expect(screen.getByTestId('recent-runs')).toBeInTheDocument()
  })

  it('uses the shared all-time label in no-data copy', async () => {
    state.rawWindow = 'all'
    state.useStats.mockReturnValue({ data: { ...stats, runsByDay: [{ ...stats.runsByDay[0], total: 0 }], costByDay: [{ date: '2026-07-20', cost: 0 }], runsByCharter: [] }, isLoading: false })
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(screen.getAllByText(/No data for all time/i).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText(/overview of charter run activity for all time/i)).toBeInTheDocument()
  })

  it.each([7, 14, 30] as const)('shows selected-window no-data messages for all-zero daily data at %s days', async (days) => {
    state.rawWindow = String(days)
    state.useStats.mockReturnValue({ data: { ...stats, runsByDay: [{ ...stats.runsByDay[0], total: 0 }], costByDay: [{ date: '2026-07-20', cost: 0 }], runsByCharter: [] }, isLoading: false })
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(screen.getAllByText(new RegExp(`No data for the last ${days} days`, 'i')).length).toBeGreaterThanOrEqual(2)
  })

  it.each([7, 14, 30] as const)('renders a fixed-height charter no-data card for an empty charter list at %s days', async (days) => {
    state.rawWindow = String(days)
    state.useStats.mockReturnValue({ data: { ...stats, runsByCharter: [] }, isLoading: false })
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(screen.getByText(`No data for the last ${days} days`)).toBeInTheDocument()
  })

  it('keeps the Recent Runs request globally scoped and independent of selected window', async () => {
    state.rawWindow = '7'
    const DashboardContent = await content()
    render(<DashboardContent />)
    expect(state.useRuns).toHaveBeenCalledTimes(1)
    expect(state.useRuns).toHaveBeenCalledWith({ page: 1, page_size: 10 })
  })
})
