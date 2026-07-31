/**
 * Tests for computeETA in @/lib/utils/etaCalc.
 * RED phase — the module does not exist yet; tests fail with "module not found".
 */
import { describe, expect, it } from 'vitest'
import { computeETA, estimateRemainingMs } from '@/lib/utils/etaCalc'
import type { ETAInput } from '@/lib/utils/etaCalc'
import type { TaskSubtask, StepStats, AssigneeStats } from '@/lib/types/task'

// ─── helpers ────────────────────────────────────────────────────────────────

function makeStat(medianMs: number) {
  return {
    samples: [],
    medianMs,
    p75Ms: medianMs * 1.25,
    slowThresholdMs: medianMs * 1.5,
  }
}

function makeSubtask(overrides: Partial<TaskSubtask>): TaskSubtask {
  return {
    id: 'st-1',
    step: 'plan',
    assignee: 'planner',
    status: 'pending',
    ...overrides,
  }
}

// ─── tests ──────────────────────────────────────────────────────────────────

describe('computeETA', () => {
  it.each([
    ['not-a-date', '2026-01-01T00:01:00Z'],
    ['2026-01-01T00:00:00Z', 'not-a-date'],
    ['2026-01-01T00:02:00Z', '2026-01-01T00:01:00Z'],
  ])('ignores malformed or reversed completed timing and returns finite fallback output', (started_at, completed_at) => {
    const result = computeETA({
      subtasks: [makeSubtask({ status: 'done', step: 'plan', started_at, completed_at })],
      stepStats: { plan: makeStat(60_000) },
    })
    expect(result.hasData).toBe(false)
    expect(Number.isFinite(result.medianTotalMs)).toBe(true)
    expect(Number.isFinite(result.paceMultiplier)).toBe(true)
    expect(Number.isFinite(result.remainingMs)).toBe(true)
  })

  it('hasData=false when no completed subtasks have timing', () => {
    const input: ETAInput = {
      subtasks: [
        makeSubtask({ status: 'pending' }),
        makeSubtask({ id: 'st-2', step: 'implement', status: 'running', started_at: '2026-01-01T00:00:00Z' }),
      ],
      stepStats: { plan: makeStat(60_000), implement: makeStat(120_000) },
    }
    expect(computeETA(input).hasData).toBe(false)
  })

  it('hasData=false when completed timed subtask has no matching step stats', () => {
    // The subtask is done with timing, but its step is absent from stepStats
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          status: 'done',
          step: 'mystery-step',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z',
        }),
      ],
      stepStats: { plan: makeStat(60_000) }, // mystery-step absent
    }
    expect(computeETA(input).hasData).toBe(false)
  })

  it('paceMultiplier=1.0 for single completed step at exactly median duration', () => {
    // actual = 60 000 ms = medianMs → pace = 1.0
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          status: 'done',
          step: 'plan',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms
        }),
      ],
      stepStats: { plan: makeStat(60_000) },
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.paceMultiplier).toBeCloseTo(1.0, 5)
  })

  it('paceMultiplier is average across multiple completed steps', () => {
    // plan: actual 120 000 ms / median 60 000 ms → pace 2.0
    // implement: actual 30 000 ms / median 60 000 ms → pace 0.5
    // average pace = (2.0 + 0.5) / 2 = 1.25
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1', step: 'plan', status: 'done',
          started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:02:00Z',
        }),
        makeSubtask({
          id: 'st-2', step: 'implement', status: 'done',
          started_at: '2026-01-01T00:02:00Z', completed_at: '2026-01-01T00:02:30Z',
        }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        implement: makeStat(60_000),
      },
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.paceMultiplier).toBeCloseTo(1.25, 5)
  })

  it('remainingMs = sum(medianMs × pace) for pending+running subtasks', () => {
    // pace = 1.5 (plan done in 90 000 ms, median 60 000 ms)
    // review pending, medianMs=100 000 → remaining = 100 000 * 1.5 = 150 000
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1', step: 'plan', status: 'done',
          started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:30Z',
        }),
        makeSubtask({ id: 'st-2', step: 'review', status: 'pending' }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        review: makeStat(100_000),
      },
    }
    const result = computeETA(input)
    expect(result.remainingMs).toBeCloseTo(150_000, -1)
  })

  it('skips remaining steps with no historical stats (contributes 0 to remainingMs)', () => {
    // pace = 1.0 (plan done at exact median)
    // pending 'mystery-step' → no stats → 0
    // pending 'review' → 60 000 * 1.0 = 60 000
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1', step: 'plan', status: 'done',
          started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z',
        }),
        makeSubtask({ id: 'st-2', step: 'mystery-step', status: 'pending' }),
        makeSubtask({ id: 'st-3', step: 'review', status: 'pending' }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        review: makeStat(60_000),
        // mystery-step absent
      },
    }
    const result = computeETA(input)
    expect(result.remainingMs).toBeCloseTo(60_000, -1)
  })

  it('medianTotalMs = sum of all subtask step medians', () => {
    // plan=60 000, implement=120 000, review=30 000 → total=210 000
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1', step: 'plan', status: 'done',
          started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z',
        }),
        makeSubtask({ id: 'st-2', step: 'implement', status: 'running', started_at: '2026-01-01T00:01:00Z' }),
        makeSubtask({ id: 'st-3', step: 'review', status: 'pending' }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        implement: makeStat(120_000),
        review: makeStat(30_000),
      },
    }
    const result = computeETA(input)
    expect(result.medianTotalMs).toBe(210_000)
  })

  it('remainingMs = 0 when all subtasks done (hasData=true)', () => {
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1', step: 'plan', status: 'done',
          started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z',
        }),
        makeSubtask({
          id: 'st-2', step: 'implement', status: 'done',
          started_at: '2026-01-01T00:01:00Z', completed_at: '2026-01-01T00:03:00Z',
        }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        implement: makeStat(120_000),
      },
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.remainingMs).toBe(0)
  })

  // ─── estimateRemainingMs ─────────────────────────────────────────────────

  it('estimateRemainingMs returns null when done >= total', () => {
    const stepStats: StepStats = {
      plan: makeStat(60_000),
    }
    expect(estimateRemainingMs(3, 3, stepStats)).toBeNull()
    expect(estimateRemainingMs(5, 3, stepStats)).toBeNull()
  })

  it('estimateRemainingMs returns null when stepStats is empty object', () => {
    expect(estimateRemainingMs(1, 3, {})).toBeNull()
  })

  it('estimateRemainingMs uses average of all step medians times remaining steps', () => {
    // stepStats: plan=60 000, implement=120 000 → avg = 90 000
    // done=1, total=3 → remaining=2 → result = 90 000 * 2 = 180 000
    const stepStats: StepStats = {
      plan: makeStat(60_000),
      implement: makeStat(120_000),
    }
    expect(estimateRemainingMs(1, 3, stepStats)).toBeCloseTo(180_000, -1)
  })

  it('estimateRemainingMs handles single step stat correctly', () => {
    // stepStats: plan=60 000 only → avg = 60 000
    // done=0, total=2 → remaining=2 → result = 60 000 * 2 = 120 000
    const stepStats: StepStats = {
      plan: makeStat(60_000),
    }
    expect(estimateRemainingMs(0, 2, stepStats)).toBeCloseTo(120_000, -1)
  })

  it('remainingMs = 0 when all subtasks done or failed (no pending/running)', () => {
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1', step: 'plan', status: 'done',
          started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:01:00Z',
        }),
        makeSubtask({ id: 'st-2', step: 'implement', status: 'failed' }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        implement: makeStat(120_000),
      },
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.remainingMs).toBe(0)
  })
})

// ─── Step label normalization ────────────────────────────────────────────────

describe('computeETA — step label normalization', () => {
  it('resolves pace factor when completed step has decorated label', () => {
    // stepStats keyed 'plan'; subtask step is 'plan — detail suffix'
    // normalizeStepLabel should strip the suffix and find the 'plan' stat
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan — detail suffix',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms = medianMs → pace 1.0
        }),
      ],
      stepStats: { plan: makeStat(60_000) },
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.paceMultiplier).toBeCloseTo(1.0, 5)
  })

  it('resolves remainingMs when pending step has decorated label', () => {
    // pace from done 'plan' step = 1.0; pending 'review — extra context' maps to 'review' stat
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms, median 60 000 → pace 1.0
        }),
        makeSubtask({ id: 'st-2', step: 'review — extra context', status: 'pending' }),
      ],
      stepStats: {
        plan: makeStat(60_000),
        review: makeStat(100_000),
      },
    }
    const result = computeETA(input)
    expect(result.remainingMs).toBeGreaterThan(0)
    expect(result.remainingMs).toBeCloseTo(100_000, -1) // 100 000 * pace 1.0
  })

  it('two differently-decorated suffixes on same prefix use same stat', () => {
    // 'plan — v1' (done) and 'plan — v2' (pending) both normalize to 'plan'
    // pace comes from the done step; remaining from the pending step
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan — v1',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms, median 60 000 → pace 1.0
        }),
        makeSubtask({ id: 'st-2', step: 'plan — v2', status: 'pending' }),
      ],
      stepStats: { plan: makeStat(60_000) },
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.paceMultiplier).toBeCloseTo(1.0, 5)
    expect(result.remainingMs).toBeCloseTo(60_000, -1)
  })
})

// ─── Assignee fallback ───────────────────────────────────────────────────────

describe('computeETA — assignee fallback', () => {
  it('uses assigneeStats median when pending step has no normalized stat match', () => {
    // 'novel-task' absent from stepStats; assignee 'implementer' has medianMs 90_000
    // pace is 1.0 from 'plan' done step; remainingMs = 90_000 * 1.0
    const assigneeStats: AssigneeStats = {
      implementer: { samples: [], medianMs: 90_000 },
    }
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms, median 60 000 → pace 1.0
        }),
        makeSubtask({ id: 'st-2', step: 'novel-task', assignee: 'implementer', status: 'pending' }),
      ],
      stepStats: { plan: makeStat(60_000) },
      assigneeStats,
    }
    const result = computeETA(input)
    expect(result.remainingMs).toBeCloseTo(90_000 * result.paceMultiplier, -1)
  })

  it('contributes 0 when pending step has no stat AND no assignee match', () => {
    // 'novel-task' absent from stepStats; assignee 'implementer' absent from assigneeStats
    const assigneeStats: AssigneeStats = {
      planner: { samples: [], medianMs: 60_000 },
    }
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z',
        }),
        makeSubtask({ id: 'st-2', step: 'novel-task', assignee: 'implementer', status: 'pending' }),
      ],
      stepStats: { plan: makeStat(60_000) },
      assigneeStats,
    }
    expect(() => computeETA(input)).not.toThrow()
    const result = computeETA(input)
    expect(result.remainingMs).toBe(0)
  })

  it('ETAInput.assigneeStats undefined — no crash, hasData correct', () => {
    // No assigneeStats field at all; no timed completed steps with stats
    const input: ETAInput = {
      subtasks: [
        makeSubtask({ id: 'st-1', step: 'novel-task', status: 'pending' }),
      ],
      stepStats: {},
      // assigneeStats intentionally absent
    }
    expect(() => computeETA(input)).not.toThrow()
    const result = computeETA(input)
    expect(result.hasData).toBe(false)
  })

  it('assignee fallback is scaled by paceMultiplier', () => {
    // completed 'plan' step: actual 120 000 ms / median 60 000 ms → pace 2.0
    // pending 'novel-task' (assignee 'implementer') assigneeStats medianMs 60 000
    // expectedRemaining = 60 000 * 2.0 = 120 000
    const assigneeStats: AssigneeStats = {
      implementer: { samples: [], medianMs: 60_000 },
    }
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:02:00Z', // 120 000 ms, median 60 000 → pace 2.0
        }),
        makeSubtask({ id: 'st-2', step: 'novel-task', assignee: 'implementer', status: 'pending' }),
      ],
      stepStats: { plan: makeStat(60_000) },
      assigneeStats,
    }
    const result = computeETA(input)
    expect(result.paceMultiplier).toBeCloseTo(2.0, 5)
    expect(result.remainingMs).toBeCloseTo(120_000, -1)
  })

  it('medianTotalMs includes assignee fallback for steps not in stepStats', () => {
    // 'novel-task' absent from stepStats; assignee 'implementer' medianMs 90 000
    // medianTotalMs = plan (60 000) + novel-task (90 000 via assignee) = 150 000
    const assigneeStats: AssigneeStats = {
      implementer: { samples: [], medianMs: 90_000 },
    }
    const input: ETAInput = {
      subtasks: [
        makeSubtask({
          id: 'st-1',
          step: 'plan',
          status: 'done',
          started_at: '2026-01-01T00:00:00Z',
          completed_at: '2026-01-01T00:01:00Z', // 60 000 ms, median 60 000 → pace 1.0
        }),
        makeSubtask({ id: 'st-2', step: 'novel-task', assignee: 'implementer', status: 'pending' }),
      ],
      stepStats: { plan: makeStat(60_000) },
      assigneeStats,
    }
    const result = computeETA(input)
    expect(result.medianTotalMs).toBe(150_000)
  })
})

// ─── runMedianMs fallback regression guard ────────────────────────────────────

describe('computeETA — runMedianMs fallback regression guard', () => {
  it('still uses runMedianMs when timedCompleted is empty (regression guard)', () => {
    // All subtasks are pending/running with no done steps → timedCompleted.length === 0
    // runMedianMs present → should fall back to charter-level estimate
    const runStarted = new Date(Date.now() - 60_000).toISOString() // started 1 minute ago
    const input: ETAInput = {
      subtasks: [
        makeSubtask({ id: 'st-1', step: 'plan', status: 'pending' }),
        makeSubtask({ id: 'st-2', step: 'implement', status: 'running', started_at: runStarted }),
      ],
      stepStats: { plan: makeStat(60_000), implement: makeStat(120_000) },
      runMedianMs: 300_000,
      runStarted,
    }
    const result = computeETA(input)
    expect(result.hasData).toBe(true)
    expect(result.remainingMs).toBeGreaterThan(0)
  })
})
