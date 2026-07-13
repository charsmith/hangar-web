/**
 * Tests for computeETA in @/lib/utils/etaCalc.
 * RED phase — the module does not exist yet; tests fail with "module not found".
 */
import { describe, expect, it } from 'vitest'
import { computeETA } from '@/lib/utils/etaCalc'
import type { ETAInput } from '@/lib/utils/etaCalc'
import type { TaskSubtask, StepStats } from '@/lib/types/task'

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
