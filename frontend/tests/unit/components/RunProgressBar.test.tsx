/**
 * Tests for RunProgressBar component from @/components/runs/RunProgressBar.
 *
 * RED phase — the component does not exist yet; tests fail with "module not found".
 */
import React from 'react'
import { render, screen, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { RunProgressBar } from '@/components/runs/RunProgressBar'
import { useCharterStepStats } from '@/lib/api'

const { mockComputeETA } = vi.hoisted(() => ({ mockComputeETA: vi.fn() }))
vi.mock('@/lib/utils/etaCalc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/utils/etaCalc')>()
  return { ...actual, computeETA: (input: unknown) => mockComputeETA(input) }
})

// ─── Mock useCharterStepStats (hoisted by Vitest) ─────────────────────────────
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    useCharterStepStats: vi.fn().mockReturnValue({ data: undefined }),
  }
})

// ─── tests ──────────────────────────────────────────────────────────────────

describe('RunProgressBar', () => {
  it('renders without crashing when given done=1, total=3', () => {
    expect(() => render(<RunProgressBar done={1} total={3} />)).not.toThrow()
  })

  it('renders a progressbar element with role="progressbar"', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
  })

  it('aria-valuenow equals Math.round((done/total)*100) — for done=1, total=3, expect 33', () => {
    render(<RunProgressBar done={1} total={3} />)
    const bar = screen.getByRole('progressbar')
    expect(Number(bar.getAttribute('aria-valuenow'))).toBe(33)
  })

  it('aria-valuemin is 0', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemin')).toBe('0')
  })

  it('aria-valuemax is 100', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('100')
  })

  it('shows "1 / 3 steps" label', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByText(/1 \/ 3 steps/i)).toBeInTheDocument()
  })

  it('progress bar fill width style is "33%" for done=1, total=3', () => {
    render(<RunProgressBar done={1} total={3} />)
    // The inner fill div should have a width style of 33%
    const bar = screen.getByRole('progressbar')
    // Find the inner div that represents the fill
    const fill = bar.querySelector('div')
    expect(fill).not.toBeNull()
    expect(fill?.style.width).toBe('33%')
  })

  it('shows "~2m remaining" when eta.remainingMs = 120000', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 120_000 }} />)
    expect(screen.getByText(/~2m remaining/i)).toBeInTheDocument()
  })

  it('omits ETA text when no eta prop is passed', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('omits ETA text when eta.remainingMs = 0', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 0 }} />)
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('returns null (renders nothing) when total = 0', () => {
    const { container } = render(<RunProgressBar done={0} total={0} />)
    expect(container.firstChild).toBeNull()
  })

  it('ETA label shows "~5m remaining" for exactly 300000ms', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 300_000 }} />)
    expect(screen.getByText(/~5m remaining/i)).toBeInTheDocument()
  })

  it('ETA label rounds up: 300001ms → "~6m remaining"', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 300_001 }} />)
    expect(screen.getByText(/~6m remaining/i)).toBeInTheDocument()
  })
})

// ─── Within-step interpolation (new feature) ──────────────────────────────────

describe('RunProgressBar — within-step interpolation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // Default: no step stats available
    vi.mocked(useCharterStepStats).mockReturnValue({ data: undefined } as ReturnType<typeof useCharterStepStats>)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('renders without crashing when runningStep prop is provided', () => {
    const startedAt = new Date(Date.now()).toISOString()
    expect(() =>
      render(
        <RunProgressBar
          done={1}
          total={3}
          isRunning
          charter="test-charter"
          runningStep={{ step: 'plan', startedAt }}
        />
      )
    ).not.toThrow()
  })

  it('aria-valuenow is Math.round(done/total*100) on initial render when useCharterStepStats returns no data', () => {
    const startedAt = new Date(Date.now()).toISOString()
    render(
      <RunProgressBar
        done={1}
        total={5}
        isRunning
        charter="test-charter"
        runningStep={{ step: 'plan', startedAt }}
      />
    )
    // Base pct = Math.round(1/5*100) = 20; no stepStats so no interpolation
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(20)
  })

  it('fill div style.width is an integer percent string in fallback (no stepStats)', () => {
    render(<RunProgressBar done={1} total={3} isRunning charter="test-charter" />)
    const fill = screen.getByRole('progressbar').querySelector('div')
    expect(fill).not.toBeNull()
    // Should be e.g. '33%' — an integer, not '33.333...%'
    expect(fill?.style.width).toMatch(/^\d+%$/)
  })

  it('fill div has CSS transition containing "width 1s linear"', () => {
    render(<RunProgressBar done={1} total={3} isRunning charter="test-charter" />)
    const fill = screen.getByRole('progressbar').querySelector('div')
    expect(fill?.style.transition).toContain('width 1s linear')
  })

  it('setInterval tick: after 1000ms aria-valuenow increases when elapsedMs > 0 and stepStats has medianMs', () => {
    vi.mocked(useCharterStepStats).mockReturnValue({
      data: { stepStats: { plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 } }, runMedianMs: null },
    } as ReturnType<typeof useCharterStepStats>)
    const startedAt = new Date(Date.now()).toISOString() // started at fake-timer "now"
    render(
      <RunProgressBar
        done={1}
        total={5}
        isRunning
        charter="test-charter"
        runningStep={{ step: 'plan', startedAt }}
      />
    )
    const before = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    act(() => { vi.advanceTimersByTime(1_000) })
    const after = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    // After 1s elapsed (of 60s predicted), progress should increase
    expect(after).toBeGreaterThan(before)
  })

  it('falls back to static pct when runningStep is undefined', () => {
    render(<RunProgressBar done={2} total={4} isRunning charter="test-charter" />)
    // No runningStep → no interpolation → static = Math.round(2/4*100) = 50
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(50)
  })

  it('falls back to static pct when useCharterStepStats returns empty stepStats {}', () => {
    vi.mocked(useCharterStepStats).mockReturnValue({
      data: { stepStats: {}, runMedianMs: null },
    } as ReturnType<typeof useCharterStepStats>)
    const startedAt = new Date(Date.now()).toISOString()
    render(
      <RunProgressBar
        done={1}
        total={3}
        isRunning
        charter="test-charter"
        runningStep={{ step: 'plan', startedAt }}
      />
    )
    // No medianMs data → getPredictedMs returns null → falls back to static pct = 33
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(33)
  })

  it('falls back to static pct when runningStep.startedAt is an invalid date string (isNaN guard)', () => {
    vi.mocked(useCharterStepStats).mockReturnValue({
      data: { stepStats: { plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 } }, runMedianMs: null },
    } as ReturnType<typeof useCharterStepStats>)
    render(
      <RunProgressBar
        done={1}
        total={3}
        isRunning
        charter="test-charter"
        runningStep={{ step: 'plan', startedAt: 'NOT-A-DATE' }}
      />
    )
    // isNaN(Date.parse('NOT-A-DATE')) is true → fallback to static = 33
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(33)
    // Advance time — value should NOT change (no interpolation running)
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBe(33)
  })

  it('aria-valuenow does not exceed Math.round(basePercent + 0.99 * stepWidth) even when elapsed >> predicted', () => {
    vi.mocked(useCharterStepStats).mockReturnValue({
      data: { stepStats: { plan: { samples: [], medianMs: 1_000, p75Ms: 1_500, slowThresholdMs: 2_000 } }, runMedianMs: null },
    } as ReturnType<typeof useCharterStepStats>)
    const startedAt = new Date(Date.now() - 999_999).toISOString() // way past predicted
    render(
      <RunProgressBar
        done={1}
        total={5}
        isRunning
        charter="test-charter"
        runningStep={{ step: 'plan', startedAt }}
      />
    )
    act(() => { vi.advanceTimersByTime(1_000) })
    const valuenow = Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))
    // basePercent = Math.round(1/5*100) = 20, stepWidth = (1/5)*100 = 20
    // max = Math.round(20 + 0.99 * 20) = Math.round(39.8) = 40
    expect(valuenow).toBeLessThanOrEqual(40)
    // But should be above the base (interpolation applied)
    expect(valuenow).toBeGreaterThan(20)
  })

  it('returns null (no DOM) for total=0 — no NaN rendered', () => {
    const { container } = render(<RunProgressBar done={0} total={0} isRunning charter="test-charter" />)
    expect(container.firstChild).toBeNull()
  })

  it('clearInterval is called on unmount — no timer leak (setInterval spy / fake timers)', () => {
    vi.mocked(useCharterStepStats).mockReturnValue({
      data: { stepStats: { plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 } }, runMedianMs: null },
    } as ReturnType<typeof useCharterStepStats>)
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')
    const startedAt = new Date(Date.now()).toISOString()
    const { unmount } = render(
      <RunProgressBar
        done={1}
        total={5}
        isRunning
        charter="test-charter"
        runningStep={{ step: 'plan', startedAt }}
      />
    )
    unmount()
    // clearInterval must have been called (cleanup function ran)
    expect(clearIntervalSpy).toHaveBeenCalled()
    clearIntervalSpy.mockRestore()
  })
})

// ─── Composition, lifecycle, and active units ───────────────────────────────

describe('RunProgressBar — active ETA lifecycle contract', () => {
  beforeEach(() => {
    mockComputeETA.mockReset()
    mockComputeETA.mockReturnValue({ medianTotalMs: 300_000, paceMultiplier: 1, remainingMs: 120_000, activeRemainingMs: 120_000, hasData: true })
  })

  it('prefers task composition over the legacy done/total estimate', () => {
    const tasks = [
      { id: 'plan', step: 'plan', assignee: 'planner', status: 'done', started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z' },
      { id: 'review', step: 'review', assignee: 'reviewer', status: 'pending' },
    ]
    render(React.createElement(RunProgressBar, {
      done: 99, total: 100, isRunning: true, charter: 'test-charter', tasks,
      runStarted: '2026-01-01T00:00:00Z', status: 'running',
      stepStats: { plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 }, review: { samples: [], medianMs: 120_000, p75Ms: 150_000, slowThresholdMs: 180_000 } },
    } as never))
    expect(mockComputeETA).toHaveBeenCalledWith(expect.objectContaining({ subtasks: tasks }))
    expect(screen.getByText(/active.*remaining|remaining.*active/i)).toBeInTheDocument()
  })

  it('suppresses active ETA for suspended and completed runs but keeps static progress', () => {
    for (const status of ['suspended', 'completed']) {
      mockComputeETA.mockClear()
      const { unmount } = render(React.createElement(RunProgressBar, {
        done: 1, total: 2, isRunning: true, charter: 'test-charter', status,
        tasks: [{ id: 'pending', step: 'plan', assignee: 'planner', status: 'pending' }],
        runStarted: '2026-01-01T00:00:00Z',
      } as never))
      expect(mockComputeETA).not.toHaveBeenCalled()
      expect(screen.getAllByRole('progressbar').at(-1)).toBeInTheDocument()
      unmount()
    }
  })

  it('does not allow an explicit legacy ETA override to replace composition ETA', () => {
    render(React.createElement(RunProgressBar, {
      done: 1, total: 2, isRunning: true, charter: 'test-charter', eta: { remainingMs: 999_000 },
      tasks: [{ id: 'pending', step: 'plan', assignee: 'planner', status: 'pending' }], runStarted: '2026-01-01T00:00:00Z', status: 'running',
    } as never))
    expect(mockComputeETA).toHaveBeenCalled()
    expect(screen.getByText(/~2m active remaining|active.*remaining/i)).toBeInTheDocument()
    expect(screen.queryByText(/~17m/)).not.toBeInTheDocument()
  })

  it('does not interpolate or show ETA for a partial lifecycle even when isRunning is true', () => {
    render(React.createElement(RunProgressBar, {
      done: 1, total: 2, isRunning: true, charter: 'test-charter', status: 'partial',
      eta: { remainingMs: 120_000 }, runningStep: { step: 'plan', startedAt: new Date(Date.now() - 30_000).toISOString() },
      tasks: [{ id: 'pending', step: 'plan', assignee: 'planner', status: 'pending' }],
    } as never))
    expect(mockComputeETA).not.toHaveBeenCalled()
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
    expect(screen.getByText(/1 \/ 2 steps/)).toBeInTheDocument()
  })

  it('falls back to static progress when run start is invalid', () => {
    render(React.createElement(RunProgressBar, {
      done: 1, total: 3, isRunning: true, charter: 'test-charter', runStarted: 'invalid', status: 'running',
      tasks: [{ id: 'pending', step: 'plan', assignee: 'planner', status: 'pending' }],
    } as never))
    expect(mockComputeETA).not.toHaveBeenCalled()
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('33')
  })

  it('uses assignee stats when the running step has no step stat', () => {
    vi.mocked(useCharterStepStats).mockReturnValue({ data: { stepStats: {}, assigneeStats: { planner: { samples: [], medianMs: 60_000 } }, runMedianMs: null } } as never)
    mockComputeETA.mockReturnValue({ medianTotalMs: 60_000, paceMultiplier: 1, remainingMs: 60_000, hasData: true })
    render(React.createElement(RunProgressBar, {
      done: 1, total: 2, isRunning: true, charter: 'test-charter', status: 'running', runStarted: new Date(Date.now() - 30_000).toISOString(),
      runningStep: { step: 'novel', startedAt: new Date(Date.now() - 30_000).toISOString() },
      tasks: [{ id: 'pending', step: 'novel', assignee: 'planner', status: 'pending' }], assigneeStats: { planner: { samples: [], medianMs: 60_000 } },
    } as never))
    expect(mockComputeETA).toHaveBeenCalledWith(expect.objectContaining({ assigneeStats: expect.any(Object) }))
  })

  it.each([
    { wallClockMs: 120_000, processingMs: 60_000 },
    { wallClockMs: 0, processingMs: 0 },
    { wallClockMs: 100, processingMs: 200 },
    { wallClockMs: Number.NaN, processingMs: 1 },
  ])('keeps interpolation finite for every duration decomposition shape', (durationBreakdown) => {
    vi.useFakeTimers()
    const startedAt = new Date(Date.now() - 30_000).toISOString()
    render(React.createElement(RunProgressBar, {
      done: 1, total: 2, isRunning: true, charter: 'test-charter', status: 'running', runStarted: startedAt,
      runningStep: { step: 'plan', startedAt }, stepStats: { plan: { samples: [], medianMs: 60_000, p75Ms: 70_000, slowThresholdMs: 90_000 } }, durationBreakdown,
    } as never))
    expect(Number(screen.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(50)
    vi.useRealTimers()
  })
})
