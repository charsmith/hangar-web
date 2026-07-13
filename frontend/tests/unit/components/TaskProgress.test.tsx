/**
 * Tests for TaskProgress component.
 * RED phase — the component does not exist yet.
 *
 * computeETA is mocked so tests control ETA output independently.
 */
import React from 'react'
import { render, screen, act } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import type { TaskSubtask, StepStats } from '@/lib/types/task'
import { TaskProgress } from '@/components/runs/TaskProgress'

// ─── Mock computeETA ─────────────────────────────────────────────────────────
const mockComputeETA = vi.fn()
vi.mock('@/lib/utils/etaCalc', () => ({
  computeETA: (input: unknown) => mockComputeETA(input),
}))

// ─── helpers ────────────────────────────────────────────────────────────────

function makeSubtask(overrides: Partial<TaskSubtask>): TaskSubtask {
  return {
    id: 'st-1',
    step: 'plan',
    assignee: 'planner',
    status: 'pending',
    ...overrides,
  }
}

const EMPTY_STATS: StepStats = {}
const RUN_STARTED = '2026-01-01T00:00:00Z'

// ─── tests ──────────────────────────────────────────────────────────────────

describe('TaskProgress', () => {
  beforeEach(() => {
    mockComputeETA.mockReturnValue({
      medianTotalMs: 0,
      paceMultiplier: 1,
      remainingMs: 0,
      hasData: false,
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('renders overall progress bar with role="progressbar"', () => {
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'done' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
  })

  it('progress bar width is 0% when all subtasks pending', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'pending' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'pending' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(0)
  })

  it('progress bar width is 50% with half subtasks done', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'pending' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeCloseTo(50, 0)
  })

  it('progress bar width is 100% when all subtasks done', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'done' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeCloseTo(100, 0)
  })

  it('renders a row for each subtask', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'pending' }),
      makeSubtask({ id: 'st-2', step: 'implement', status: 'running', started_at: RUN_STARTED }),
      makeSubtask({ id: 'st-3', step: 'review', status: 'done' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(3)
  })

  it('pending status badge has grey colour class', () => {
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'pending' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    const badge = screen.getByText(/pending/i)
    expect(badge.className).toMatch(/gray|grey|neutral|slate/i)
  })

  it('running status badge has blue colour class and animate-pulse', () => {
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'running', started_at: RUN_STARTED })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    const badge = screen.getByText(/running/i)
    expect(badge.className).toMatch(/blue|sky|indigo/i)
    // The badge itself or an ancestor has the pulse class
    const pulsing = badge.closest('[class*="animate-pulse"]') ?? badge
    expect(pulsing.className).toMatch(/animate-pulse/)
  })

  it('done status badge has green colour class', () => {
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'done' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.getByText(/done/i).className).toMatch(/green|emerald/i)
  })

  it('failed status badge has red colour class', () => {
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'failed' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.getByText(/failed/i).className).toMatch(/red|rose/i)
  })

  it('"slow" amber badge appears when done subtask duration > 1.5× historical median', () => {
    // Duration 180 000 ms > slowThresholdMs 90 000 ms → "slow"
    const stepStats: StepStats = {
      plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
    }
    render(
      <TaskProgress
        tasks={[makeSubtask({
          status: 'done',
          step: 'plan',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:03:00Z', // 180 000 ms
        })]}
        stepStats={stepStats}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.getByText(/slow/i)).toBeInTheDocument()
  })

  it('"slow" badge is absent when duration ≤ 1.5× historical median', () => {
    // Duration 60 000 ms ≤ slowThresholdMs 90 000 ms → not slow
    const stepStats: StepStats = {
      plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
    }
    render(
      <TaskProgress
        tasks={[makeSubtask({
          status: 'done',
          step: 'plan',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms
        })]}
        stepStats={stepStats}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.queryByText(/slow/i)).not.toBeInTheDocument()
  })

  it('ETA section is absent when hasData=false', () => {
    mockComputeETA.mockReturnValue({
      medianTotalMs: 300_000,
      paceMultiplier: 1,
      remainingMs: 120_000,
      hasData: false,
    })
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'pending' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/pace/i)).not.toBeInTheDocument()
  })

  it('ETA section shows "~Xm remaining (pace: X.Xx)" pattern when hasData=true', () => {
    mockComputeETA.mockReturnValue({
      medianTotalMs: 300_000,
      paceMultiplier: 1.2,
      remainingMs: 120_000, // 2 minutes
      hasData: true,
    })
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'pending' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    expect(screen.getByText(/remaining/i)).toBeInTheDocument()
    expect(screen.getByText(/pace/i)).toBeInTheDocument()
  })

  it('running subtask row shows elapsed time string', () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'running', started_at: fiveMinAgo })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    // Elapsed should show some form of "Xm Ys" or similar
    expect(screen.getByText(/\d+m|\d+s/i)).toBeInTheDocument()
  })

  it('live elapsed timer updates after 1000ms via fake timers', () => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now() - 30_000).toISOString()
    render(
      <TaskProgress
        tasks={[makeSubtask({ status: 'running', started_at: startedAt })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
      />
    )
    const before = screen.getByText(/\d+m|\d+s/i).textContent

    act(() => { vi.advanceTimersByTime(1_000) })

    expect(screen.getByText(/\d+m|\d+s/i).textContent).not.toBe(before)
  })
})
