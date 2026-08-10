/**
 * Tests for the runs page progress rendering — RunProgressBar integration,
 * charter deduplication for stepStats fetching, and ETA propagation.
 *
 * RED phase — the page modifications and RunProgressBar do not exist yet.
 */
import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'

// ─── Mock @/lib/api hooks ─────────────────────────────────────────────────────

const hooks = vi.hoisted(() => ({
  useRuns: vi.fn(),
  useCharters: vi.fn(),
  useCharterStepStats: vi.fn(),
}))

vi.mock('@/lib/api', () => hooks)

// ─── Mock next/link ───────────────────────────────────────────────────────────

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}))

// ─── Mock RunProgressBar to a simple sentinel div ────────────────────────────

vi.mock('@/components/runs/RunProgressBar', () => ({
  RunProgressBar: ({
    done,
    total,
    eta,
  }: {
    done: number
    total: number
    eta?: { remainingMs: number }
  }) => (
    <div
      data-testid="run-progress-bar"
      data-done={done}
      data-total={total}
      data-eta={eta?.remainingMs ?? ''}
    >
      {done} / {total} steps
      {eta && eta.remainingMs > 0 && <span>~{Math.ceil(eta.remainingMs / 60_000)}m remaining</span>}
    </div>
  ),
}))

// ─── Mock estimateRemainingMs ─────────────────────────────────────────────────

const mockEstimateRemainingMs = vi.fn()
vi.mock('@/lib/utils/etaCalc', () => ({
  estimateRemainingMs: (...args: unknown[]) => mockEstimateRemainingMs(...args),
  // keep computeETA stub so other imports don't break
  computeETA: vi.fn().mockReturnValue({ hasData: false, remainingMs: 0, paceMultiplier: 1, medianTotalMs: 0 }),
}))

// ─── helpers ──────────────────────────────────────────────────────────────────

function makeRun(overrides: Record<string, unknown> = {}) {
  return {
    charter: 'my-charter',
    run_id: 'run-1',
    kind: 'team',
    task: 'Do a thing',
    started: '2026-01-01T00:00:00Z',
    lastActivityAt: '2026-01-01T00:00:00Z',
    completed: null,
    outcome: null,
    status: 'running',
    result: 'unknown',
    cost: null,
    durationMs: null,
    memberCount: 3,
    targetDir: undefined,
    ...overrides,
  }
}

async function renderPage() {
  const { default: RunsPage } = await import('@/app/runs/page')
  render(<RunsPage />)
}

// ─── setup / teardown ─────────────────────────────────────────────────────────

beforeEach(() => {
  vi.resetModules()
  mockEstimateRemainingMs.mockReturnValue(null)

  // Default: no charters, no runs
  hooks.useCharters.mockReturnValue({ data: { items: [] }, isLoading: false })
  hooks.useRuns.mockReturnValue({
    data: { items: [], total: 0 },
    isLoading: false,
  })
  hooks.useCharterStepStats.mockReturnValue({ data: {}, isLoading: false })
})

// ─── tests ────────────────────────────────────────────────────────────────────

describe('RunsPage progress rendering', () => {
  it('RunProgressBar renders in Task cell when run.taskProgress is present', async () => {
    hooks.useRuns.mockReturnValue({
      data: {
        items: [makeRun({ taskProgress: { done: 1, total: 3 } })],
        total: 1,
      },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByTestId('run-progress-bar')).toBeInTheDocument()
  })

  it('RunProgressBar is NOT rendered when run.taskProgress is absent', async () => {
    hooks.useRuns.mockReturnValue({
      data: {
        items: [makeRun()], // no taskProgress
        total: 1,
      },
      isLoading: false,
    })
    await renderPage()
    expect(screen.queryByTestId('run-progress-bar')).not.toBeInTheDocument()
  })

  it('ETA is NOT rendered for a completed run even when taskProgress is present and stepStats available', async () => {
    mockEstimateRemainingMs.mockReturnValue(120_000)
    hooks.useRuns.mockReturnValue({
      data: {
        items: [
          makeRun({
            status: 'completed',
            result: 'success',
            outcome: 'success',
            completed: '2026-01-01T01:00:00Z',
            taskProgress: { done: 3, total: 3 },
          }),
        ],
        total: 1,
      },
      isLoading: false,
    })
    hooks.useCharterStepStats.mockReturnValue({
      data: { plan: { medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000, samples: [] } },
      isLoading: false,
    })
    await renderPage()
    // RunProgressBar may render but ETA should not appear for completed run
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('ETA is NOT rendered for a failed run even when taskProgress is present and stepStats available', async () => {
    mockEstimateRemainingMs.mockReturnValue(60_000)
    hooks.useRuns.mockReturnValue({
      data: {
        items: [
          makeRun({
            status: 'failed',
            result: 'failure',
            outcome: 'error',
            completed: '2026-01-01T01:00:00Z',
            taskProgress: { done: 1, total: 3 },
          }),
        ],
        total: 1,
      },
      isLoading: false,
    })
    hooks.useCharterStepStats.mockReturnValue({
      data: { plan: { medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000, samples: [] } },
      isLoading: false,
    })
    await renderPage()
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('charter deduplication: at most 3 unique running-run charter names are collected', async () => {
    // 5 running runs across 5 different charters — page should only call useCharterStepStats
    // for the first 3 unique running charters (or some cap, not all 5)
    hooks.useRuns.mockReturnValue({
      data: {
        items: [
          makeRun({ charter: 'charter-1', run_id: 'r1', status: 'running', taskProgress: { done: 1, total: 3 } }),
          makeRun({ charter: 'charter-2', run_id: 'r2', status: 'running', taskProgress: { done: 1, total: 3 } }),
          makeRun({ charter: 'charter-3', run_id: 'r3', status: 'running', taskProgress: { done: 1, total: 3 } }),
          makeRun({ charter: 'charter-4', run_id: 'r4', status: 'running', taskProgress: { done: 1, total: 3 } }),
          makeRun({ charter: 'charter-5', run_id: 'r5', status: 'running', taskProgress: { done: 1, total: 3 } }),
        ],
        total: 5,
      },
      isLoading: false,
    })
    await renderPage()
    // useCharterStepStats should be called at most 3 times (unique charter cap)
    expect(hooks.useCharterStepStats.mock.calls.length).toBeLessThanOrEqual(3)
  })

  it('charter deduplication: non-running runs are ignored when building runningCharters', async () => {
    hooks.useRuns.mockReturnValue({
      data: {
        items: [
          makeRun({ charter: 'charter-a', run_id: 'r1', status: 'completed', taskProgress: { done: 3, total: 3 } }),
          makeRun({ charter: 'charter-b', run_id: 'r2', status: 'failed', taskProgress: { done: 1, total: 3 } }),
        ],
        total: 2,
      },
      isLoading: false,
    })
    await renderPage()
    // Neither charter-a nor charter-b should trigger a stepStats fetch since neither is running
    const calledCharters = hooks.useCharterStepStats.mock.calls.map(
      (call: unknown[]) => call[0]
    ) as string[]
    expect(calledCharters).not.toContain('charter-a')
    expect(calledCharters).not.toContain('charter-b')
  })

  it('charter deduplication: running runs without taskProgress are ignored', async () => {
    hooks.useRuns.mockReturnValue({
      data: {
        items: [
          // running but no taskProgress → not eligible for ETA → don't need stepStats
          makeRun({ charter: 'charter-x', run_id: 'r1', status: 'running' }),
        ],
        total: 1,
      },
      isLoading: false,
    })
    await renderPage()
    const calledCharters = hooks.useCharterStepStats.mock.calls.map(
      (call: unknown[]) => call[0]
    ) as string[]
    expect(calledCharters).not.toContain('charter-x')
  })

  it('ETA IS rendered for a running run when taskProgress is present and stepStats are available', async () => {
    // estimateRemainingMs returns 180 000 ms → "~3m remaining"
    mockEstimateRemainingMs.mockReturnValue(180_000)
    hooks.useRuns.mockReturnValue({
      data: {
        items: [
          makeRun({
            charter: 'my-charter',
            run_id: 'r1',
            status: 'running',
            taskProgress: { done: 1, total: 3 },
          }),
        ],
        total: 1,
      },
      isLoading: false,
    })
    hooks.useCharterStepStats.mockReturnValue({
      data: { plan: { medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000, samples: [] } },
      isLoading: false,
    })
    await renderPage()
    expect(screen.getByText(/~\d+m remaining/i)).toBeInTheDocument()
  })

  it('renders loading and error branches without attempting to render runs', async () => {
    hooks.useRuns.mockReturnValue({ data: undefined, isLoading: true, error: undefined })
    await renderPage()
    expect(screen.getByText('Loading runs')).toBeInTheDocument()

    hooks.useRuns.mockReturnValue({ data: undefined, isLoading: false, error: new Error('offline') })
    await renderPage()
    expect(screen.getByRole('alert')).toHaveTextContent('Failed to load runs.')
  })

  it('renders charter options and handles search, project, outcome, and pagination controls', async () => {
    hooks.useCharters.mockReturnValue({ data: { items: [{ name: 'alpha' }, { name: 'beta' }] }, isLoading: false })
    hooks.useRuns.mockReturnValue({ data: { items: [makeRun()], total: 26 }, isLoading: false, error: undefined })
    await renderPage()
    expect(screen.getByRole('option', { name: 'alpha' })).toBeInTheDocument()
    fireEvent.change(screen.getByPlaceholderText('Search tasks...'), { target: { value: 'needle' } })
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'repo' } })
    fireEvent.change(screen.getByLabelText('Project assignment'), { target: { value: '__none__' } })
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'alpha' } })
    fireEvent.change(screen.getAllByRole('combobox')[2], { target: { value: 'failed' } })
    fireEvent.click(screen.getByRole('button', { name: /next/i }))
    fireEvent.click(screen.getByRole('button', { name: /prev/i }))
    expect(hooks.useRuns).toHaveBeenCalled()
  })
})
