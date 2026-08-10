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

function makeSubtask(overrides: Partial<TaskSubtask> & { retry_of?: string; status?: string }): TaskSubtask {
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

  // ─── Retry-chain progress tests ──────────────────────────────────────────

  it('progress bar is 100% when chain has failed then done retry (1/1 logical steps)', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeCloseTo(100, 0)
  })

  it('progress bar is 50% when one chain done (failed+done) and one chain pending (1/2 logical)', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'pending' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeCloseTo(50, 0)
  })

  it('progress bar is 0% when both chains have only failed entries', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'failed' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(0)
  })

  it('progress bar is 0% when both chains have only running entries', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'running', started_at: RUN_STARTED }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'running', started_at: RUN_STARTED }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(0)
  })

  it('summary text reflects logical chain count not raw subtask count', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    // 2 raw subtasks but only 1 logical chain → "1 / 1"
    expect(screen.getByText(/1 \/ 1/)).toBeInTheDocument()
  })

  it('terminates and returns finite result for cyclic retry_of chain', () => {
    const subtasks = [
      makeSubtask({ id: 'A', status: 'pending', retry_of: 'B' }),
      makeSubtask({ id: 'B', step: 'impl', status: 'pending', retry_of: 'A' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    // Both cycle members belong to one canonical logical component.
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(0)
    expect(screen.getByText(/0 \/ 1/)).toBeInTheDocument()
  })

  it('orphan retry with done status counts as 100% (1/1 logical step)', () => {
    // retry_of points to an absent id — orphan becomes its own chain root
    const subtasks = [
      makeSubtask({ id: '3-impl-r1', status: 'done', retry_of: '3-impl' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeCloseTo(100, 0)
  })

  it('orphan retry with failed status counts as 0% (0/1 logical step)', () => {
    const subtasks = [
      makeSubtask({ id: '3-impl-r1', status: 'failed', retry_of: '3-impl' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(0)
  })

  it('skipped subtask contributes 0% to progress (0/1 logical steps)', () => {
    const subtasks = [makeSubtask({ id: 'st-1', status: 'skipped' })]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(0)
    expect(screen.getByText(/0 \/ 1 steps complete/i)).toBeInTheDocument()
  })

  it('"↩ retry" badge appears when subtask has retry_of set', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'done' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(screen.getByText(/↩\s*retry/i)).toBeInTheDocument()
  })

  it('"↩ retry" badge absent when subtask has no retry_of', () => {
    const subtasks = [makeSubtask({ id: 'st-1', status: 'done' })]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    expect(screen.queryByText(/↩\s*retry/i)).not.toBeInTheDocument()
  })

  it('skipped status badge renders with appropriate styling (not blue/green)', () => {
    const subtasks = [makeSubtask({ id: 'st-1', status: 'skipped' })]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    const badge = screen.getByText(/skipped/i)
    expect(badge).toBeInTheDocument()
    // skipped should not have the blue "running" or green "done" classes
    expect(badge.className).not.toMatch(/blue|green|emerald|sky/i)
  })
})

// ─── Within-step interpolation (new feature) ──────────────────────────────────

describe('TaskProgress — within-step interpolation', () => {
  const STEP_STATS_WITH_DATA: StepStats = {
    plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
  }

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

  it('renders without crashing when a running subtask with started_at and stepStats is present', () => {
    const startedAt = new Date(Date.now()).toISOString()
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'plan', status: 'running', started_at: startedAt }),
    ]
    expect(() =>
      render(
        <TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />
      )
    ).not.toThrow()
  })

  it('aria-valuenow equals Math.round(doneLogical/totalLogical*100) on initial render (base percent, before interval fires)', () => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now()).toISOString()
    // 1 done chain, 1 running chain → doneLogical=1, totalLogical=2, base=50
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'plan', status: 'running', started_at: startedAt }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />)
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(50)
  })

  it('after 1000ms fake timer advance, aria-valuenow is greater than base pct for running step with known predictedMs', () => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now()).toISOString()
    // doneLogical=1, totalLogical=2 → base=50%, stepWidth=50%
    // After 1s: stepFraction=min(1000/60000,0.99)≈0.0167, increase≈0.83 → aria=51
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'review', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'plan',   status: 'running', started_at: startedAt }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />)
    const before = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    act(() => { vi.advanceTimersByTime(1_000) })
    const after = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    expect(after).toBeGreaterThan(before)
  })

  it('falls back to static pct (aria-valuenow = Math.round(done/total*100)) when no running subtask exists', () => {
    vi.useFakeTimers()
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan',   status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'review',  status: 'pending' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />)
    // base = Math.round(1/2*100) = 50
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(50)
    act(() => { vi.advanceTimersByTime(5_000) })
    // Still 50 — no running step to interpolate
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(50)
  })

  it('falls back to static pct when stepStats is empty {}', () => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now()).toISOString()
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'running', started_at: startedAt }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    const base = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    act(() => { vi.advanceTimersByTime(5_000) })
    // getPredictedMs returns null → no interpolation → stays at static pct
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(base)
  })

  it('falls back to static pct when running subtask started_at is an invalid date string (isNaN guard)', () => {
    vi.useFakeTimers()
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'running', started_at: 'NOT-A-DATE' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />)
    const base = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    act(() => { vi.advanceTimersByTime(5_000) })
    // isNaN guard fires → no interpolation → stays at static pct
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(base)
  })

  it('aria-valuenow is always an integer (Math.round applied, no float displayed)', () => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now()).toISOString()
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'running', started_at: startedAt }),
      makeSubtask({ id: 'st-2', step: 'review', status: 'pending' }),
      makeSubtask({ id: 'st-3', step: 'impl',   status: 'pending' }),
    ]
    render(<TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />)
    act(() => { vi.advanceTimersByTime(15_000) }) // mid-interpolation
    const raw = screen.getByRole('progressbar').getAttribute('aria-valuenow') ?? ''
    // Must be a string representation of an integer (no decimal point)
    expect(raw).toMatch(/^\d+$/)
  })

  it('clearInterval is called on unmount — no timer leak', () => {
    vi.useFakeTimers()
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')
    const startedAt = new Date(Date.now()).toISOString()
    const subtasks = [
      makeSubtask({ id: 'st-1', step: 'plan', status: 'running', started_at: startedAt }),
    ]
    const { unmount } = render(
      <TaskProgress tasks={subtasks} stepStats={STEP_STATS_WITH_DATA} runStarted={RUN_STARTED} />
    )
    unmount()
    // The interpolation useEffect cleanup must call clearInterval
    expect(clearIntervalSpy).toHaveBeenCalled()
    clearIntervalSpy.mockRestore()
  })
})

// ─── Live ETA lifecycle gating ───────────────────────────────────────────────

describe('TaskProgress — live ETA lifecycle gating', () => {
  it('shows ETA and pace for an active run when showLiveEta is true', () => {
    mockComputeETA.mockReturnValue({ medianTotalMs: 300_000, paceMultiplier: 1.2, remainingMs: 120_000, hasData: true })
    render(<TaskProgress tasks={[makeSubtask({ status: 'pending' })]} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} showLiveEta />)
    expect(screen.getByText(/remaining/i)).toBeInTheDocument()
    expect(screen.getByText(/pace/i)).toBeInTheDocument()
    expect(mockComputeETA).toHaveBeenCalled()
  })

  it('does not call computeETA or render ETA when showLiveEta is false', () => {
    mockComputeETA.mockReturnValue({ medianTotalMs: 300_000, paceMultiplier: 1.2, remainingMs: 120_000, hasData: true })
    render(<TaskProgress tasks={[makeSubtask({ status: 'pending' })]} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} showLiveEta={false} />)
    expect(mockComputeETA).not.toHaveBeenCalled()
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/pace/i)).not.toBeInTheDocument()
  })

  it('does not interpolate or show a live elapsed display when live ETA is disabled', () => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now()).toISOString()
    render(<TaskProgress tasks={[makeSubtask({ status: 'running', step: 'plan', started_at: startedAt })]} stepStats={{ plan: makeStatForTaskProgress(60_000) }} runStarted={RUN_STARTED} showLiveEta={false} />)
    const before = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    act(() => { vi.advanceTimersByTime(5_000) })
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(before)
    expect(screen.queryByText(/\d+m|\d+s/i)).not.toBeInTheDocument()
  })
})

function makeStatForTaskProgress(medianMs: number) {
  return { samples: [], medianMs, p75Ms: medianMs, slowThresholdMs: medianMs * 1.5 }
}

// ─── Assignee fallback ETA ─────────────────────────────────────────────────

describe('TaskProgress — assignee fallback ETA', () => {
  beforeEach(() => {
    mockComputeETA.mockReturnValue({
      medianTotalMs: 90_000,
      paceMultiplier: 1.0,
      remainingMs: 90_000,
      hasData: true,
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('pending step absent from stepStats but assignee in assigneeStats renders non-zero ETA', () => {
    const assigneeStats = { implementer: { samples: [], medianMs: 90_000 } }
    render(
      <TaskProgress
        tasks={[makeSubtask({ id: 'st-1', step: 'novel-task', assignee: 'implementer', status: 'pending' })]}
        stepStats={EMPTY_STATS}
        runStarted={RUN_STARTED}
        assigneeStats={assigneeStats}
      />
    )
    // computeETA must have been called with assigneeStats included
    expect(mockComputeETA).toHaveBeenCalledWith(
      expect.objectContaining({ assigneeStats: expect.any(Object) })
    )
    // ETA section should be visible (hasData=true, remainingMs=90_000)
    expect(screen.getByText(/remaining/i)).toBeInTheDocument()
  })
})

// ─── Active ETA labels and lifecycle gates ───────────────────────────────────

describe('TaskProgress — active ETA lifecycle contract', () => {
  it('passes duration decomposition to ETA and labels the estimate as active', () => {
    mockComputeETA.mockReturnValue({ medianTotalMs: 300_000, paceMultiplier: 1, remainingMs: 120_000, activeRemainingMs: 120_000, hasData: true })
    const durationBreakdown = {
      wallClockMs: 600_000, processingMs: 120_000, idleMs: 480_000,
      wallClockQuality: 'exact', processingQuality: 'heuristic', idleQuality: 'heuristic',
      wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
    }
    render(React.createElement(TaskProgress, {
      tasks: [makeSubtask({ status: 'pending' })], stepStats: EMPTY_STATS, runStarted: RUN_STARTED,
      durationBreakdown, status: 'running',
    } as never))
    expect(mockComputeETA).toHaveBeenCalledWith(expect.objectContaining({ durationBreakdown }))
    expect(screen.getByText(/active.*remaining|remaining.*active/i)).toBeInTheDocument()
  })

  it.each(['suspended', 'completed', 'failed', 'killed', 'partial', 'rejected'])('suppresses live ETA for terminal/non-live status %s', (status) => {
    mockComputeETA.mockReturnValue({ medianTotalMs: 300_000, paceMultiplier: 1, remainingMs: 120_000, hasData: true })
    render(React.createElement(TaskProgress, {
      tasks: [makeSubtask({ status: 'pending' })], stepStats: EMPTY_STATS, runStarted: RUN_STARTED, status,
    } as never))
    expect(mockComputeETA).not.toHaveBeenCalled()
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('does not run live behavior when the start timestamp is invalid', () => {
    mockComputeETA.mockReturnValue({ medianTotalMs: 300_000, paceMultiplier: 1, remainingMs: 120_000, hasData: true })
    render(React.createElement(TaskProgress, {
      tasks: [makeSubtask({ status: 'pending' })], stepStats: EMPTY_STATS, runStarted: 'not-a-date', status: 'running',
    } as never))
    expect(mockComputeETA).not.toHaveBeenCalled()
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('keeps starting runs live and forwards a complete duration decomposition', () => {
    mockComputeETA.mockReturnValue({ medianTotalMs: 100_000, paceMultiplier: 1, remainingMs: 100_000, hasData: true })
    const durationBreakdown = { wallClockMs: 120_000, processingMs: 60_000, idleMs: 60_000, wallClockQuality: 'exact', processingQuality: 'exact', idleQuality: 'exact', wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger' }
    render(React.createElement(TaskProgress, { tasks: [makeSubtask({ status: 'pending' })], stepStats: { plan: makeStatForTaskProgress(100_000) }, runStarted: RUN_STARTED, status: 'starting', durationBreakdown } as never))
    expect(mockComputeETA).toHaveBeenCalledWith(expect.objectContaining({ durationBreakdown }))
  })

  it('does not render a running fill when no prediction exists', () => {
    render(<TaskProgress tasks={[makeSubtask({ status: 'running', started_at: RUN_STARTED })]} stepStats={EMPTY_STATS} runStarted={RUN_STARTED} />)
    const row = screen.getAllByRole('listitem')[0]
    expect(row.querySelector('[style*="width"]')).toBeNull()
  })

  it('uses a valid active ratio for the running row fill', () => {
    vi.useFakeTimers()
    const durationBreakdown = { wallClockMs: 120_000, processingMs: 0, idleMs: 120_000, wallClockQuality: 'exact', processingQuality: 'exact', idleQuality: 'exact', wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger' }
    render(<TaskProgress tasks={[makeSubtask({ status: 'running', step: 'plan', started_at: RUN_STARTED })]} stepStats={{ plan: makeStatForTaskProgress(60_000) }} runStarted={RUN_STARTED} durationBreakdown={durationBreakdown as never} />)
    const fill = screen.getAllByRole('listitem')[0].querySelector('[style*="width"]') as HTMLElement | null
    expect(fill).not.toBeNull()
    expect(fill?.style.width).toBe('0%')
    vi.useRealTimers()
  })
})
