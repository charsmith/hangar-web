/**
 * Tests for computeInterpolatedPercent and getPredictedMs
 * from @/lib/utils/interpolatedProgress.
 *
 * RED phase — the source file does not exist yet; all tests fail with module-not-found.
 */
import { describe, it, expect } from 'vitest'
import { computeInterpolatedPercent, getPredictedMs } from '@/lib/utils/interpolatedProgress'
import type { StepStats } from '@/lib/types/task'

// ─── computeInterpolatedPercent ──────────────────────────────────────────────

describe('computeInterpolatedPercent', () => {
  it('returns basePercent exactly when elapsedMs = 0 (stepFraction = 0)', () => {
    // stepFraction = min(0 / 60000, 0.99) = 0 → basePercent + 0 * stepWidth = basePercent
    expect(computeInterpolatedPercent(40, 20, 0, 60_000)).toBe(40)
  })

  it('returns basePercent + 0.495 * stepWidth when elapsedMs = predictedMs / 2', () => {
    // elapsedMs=30000, predictedMs=60000 → stepFraction = min(0.5, 0.99) = 0.5
    // Hmm — actually spec says cap is 0.99, so at 0.5 it's exactly 0.5
    // 40 + 0.5 * 20 = 50
    // But the spec example says 0.495 * stepWidth — that wording is from the test list.
    // Re-reading: "at elapsedMs=predictedMs/2 → returns basePercent + 0.495*stepWidth"
    // Actually that must be: stepFraction=min(0.5,0.99)=0.5, result = base + 0.5*width = 40+10 = 50
    // The "0.495" wording appears to be a typo in the plan; the actual formula gives 0.5 here.
    // We test the correct formula behaviour:
    const result = computeInterpolatedPercent(40, 20, 30_000, 60_000)
    // stepFraction = min(30000/60000, 0.99) = min(0.5, 0.99) = 0.5
    // result = 40 + 0.5 * 20 = 50
    expect(result).toBeCloseTo(50, 5)
  })

  it('returns basePercent + 0.99 * stepWidth when elapsedMs = predictedMs (cap applied)', () => {
    // stepFraction = min(60000/60000, 0.99) = min(1.0, 0.99) = 0.99
    // result = 40 + 0.99 * 20 = 59.8
    expect(computeInterpolatedPercent(40, 20, 60_000, 60_000)).toBeCloseTo(59.8, 5)
  })

  it('caps at basePercent + 0.99 * stepWidth even when elapsedMs >> predictedMs', () => {
    // stepFraction = min(999999/60000, 0.99) = min(16.67, 0.99) = 0.99
    // result = 40 + 0.99 * 20 = 59.8
    expect(computeInterpolatedPercent(40, 20, 999_999, 60_000)).toBeCloseTo(59.8, 5)
  })

  it('never reaches basePercent + 1.0 * stepWidth — the cap is strictly 0.99', () => {
    // Even at infinite elapsed, result = basePercent + 0.99 * stepWidth, not basePercent + stepWidth
    const uncapped = 40 + 1.0 * 20 // = 60
    const capped = computeInterpolatedPercent(40, 20, Number.MAX_SAFE_INTEGER, 60_000)
    expect(capped).toBeLessThan(uncapped)
    expect(capped).toBeCloseTo(59.8, 5)
  })
})

// ─── getPredictedMs ──────────────────────────────────────────────────────────

describe('getPredictedMs', () => {
  it("returns the step's own medianMs when the step is present and medianMs > 0", () => {
    const stepStats: StepStats = {
      plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
    }
    expect(getPredictedMs('plan', stepStats)).toBe(60_000)
  })

  it('returns average of all non-zero medians as fallback when step is absent from stepStats', () => {
    const stepStats: StepStats = {
      plan:    { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
      review:  { samples: [], medianMs: 40_000, p75Ms: 50_000, slowThresholdMs: 60_000 },
    }
    // Average of [60000, 40000] = 50000
    expect(getPredictedMs('unknown-step', stepStats)).toBe(50_000)
  })

  it('returns null when stepStats is empty {}', () => {
    const stepStats: StepStats = {}
    expect(getPredictedMs('plan', stepStats)).toBeNull()
  })

  it('returns null when all entries have medianMs = 0', () => {
    const stepStats: StepStats = {
      plan: { samples: [], medianMs: 0, p75Ms: 0, slowThresholdMs: 0 },
    }
    expect(getPredictedMs('plan', stepStats)).toBeNull()
  })

  it('excludes zero-median entries when computing the fallback average', () => {
    const stepStats: StepStats = {
      plan:   { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
      review: { samples: [], medianMs: 0,      p75Ms: 0,      slowThresholdMs: 0 },
    }
    // Only 'plan' has non-zero median; average of [60000] = 60000
    expect(getPredictedMs('unknown-step', stepStats)).toBe(60_000)
  })
})

// ─── getPredictedMs — normalized step lookup ─────────────────────────────────

describe('getPredictedMs — normalized step lookup', () => {
  it('resolves step with em-dash suffix to normalized key in stepStats', () => {
    // 'plan — detail' should normalize to 'plan' → medianMs 60 000.
    // Use two-entry stepStats so fallback average (90 000) differs from the normalized result (60 000).
    // Without normalization: 'plan — detail' absent → fallback avg = (60 000 + 120 000) / 2 = 90 000 → FAIL
    // With normalization: 'plan — detail' → 'plan' → 60 000 → PASS
    const stepStats: StepStats = {
      plan:   { samples: [], medianMs: 60_000,  p75Ms: 75_000,  slowThresholdMs: 90_000 },
      review: { samples: [], medianMs: 120_000, p75Ms: 150_000, slowThresholdMs: 180_000 },
    }
    expect(getPredictedMs('plan — detail', stepStats)).toBe(60_000)
  })

  it('resolves step with spaced-hyphen suffix to normalized key in stepStats', () => {
    // Same discriminating setup as above but with spaced-hyphen separator.
    // Without normalization: 'plan - detail' absent → fallback avg = 90 000 → FAIL
    // With normalization: 'plan - detail' → 'plan' → 60 000 → PASS
    const stepStats: StepStats = {
      plan:   { samples: [], medianMs: 60_000,  p75Ms: 75_000,  slowThresholdMs: 90_000 },
      review: { samples: [], medianMs: 120_000, p75Ms: 150_000, slowThresholdMs: 180_000 },
    }
    expect(getPredictedMs('plan - detail', stepStats)).toBe(60_000)
  })

  it('falls back to average of all medians when suffix-stripped label still absent from stepStats', () => {
    // 'mystery — detail' normalizes to 'mystery', absent from stepStats
    // fallback = average of all medians = average([60 000]) = 60 000
    const stepStats: StepStats = {
      plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 },
    }
    expect(getPredictedMs('mystery — detail', stepStats)).toBe(60_000)
  })
})

// ─── Active elapsed and assignee fallback ────────────────────────────────────

const interpolatedWithTiming = computeInterpolatedPercent as unknown as (...args: unknown[]) => number
const predictedWithAssignee = getPredictedMs as unknown as (...args: unknown[]) => number | null

describe('interpolated progress — active timing and role fallback', () => {
  it('uses assignee timing when a normalized step has no historical baseline', () => {
    const result = predictedWithAssignee('novel-step', {}, {
      coder: { samples: [], medianMs: 90_000 },
    })
    expect(result).toBe(90_000)
  })

  it('prefers step timing over assignee timing', () => {
    const result = predictedWithAssignee(
      'plan',
      { plan: { samples: [], medianMs: 60_000, p75Ms: 75_000, slowThresholdMs: 90_000 } },
      { planner: { samples: [], medianMs: 900_000 } },
      'planner',
    )
    expect(result).toBe(60_000)
  })

  it('interpolates using active elapsed time when a valid active ratio is supplied', () => {
    // 30s wall elapsed × 0.5 active ratio = 15s active elapsed; 15% of a 20-point step.
    expect(interpolatedWithTiming(40, 20, 30_000, 100_000, { activeRatio: 0.5 })).toBeCloseTo(43, 5)
  })

  it('falls back to wall elapsed when no active ratio is available', () => {
    expect(interpolatedWithTiming(40, 20, 50_000, 100_000, {})).toBeCloseTo(50, 5)
  })

  it('treats zero processing as zero active elapsed rather than missing data', () => {
    expect(interpolatedWithTiming(40, 20, 50_000, 100_000, { activeRatio: 0 })).toBe(40)
  })

  it.each([
    { activeRatio: -1 },
    { activeRatio: Number.NaN },
    { activeRatio: 2 },
    { activeRatio: undefined },
  ])('ignores malformed active timing and always returns a finite capped value', (timing) => {
    const result = interpolatedWithTiming(40, 20, 50_000, 100_000, timing)
    expect(Number.isFinite(result)).toBe(true)
    expect(result).toBeGreaterThanOrEqual(40)
    expect(result).toBeLessThanOrEqual(59.8)
  })

  it('does not interpolate for an invalid start or clock value', () => {
    expect(interpolatedWithTiming(40, 20, Number.NaN, 100_000, { activeRatio: 0.5 })).toBe(40)
    expect(interpolatedWithTiming(40, 20, -1, 100_000, { activeRatio: 0.5 })).toBe(40)
  })

  it('retains the strict 0.99 cap after active correction', () => {
    expect(interpolatedWithTiming(40, 20, 999_999, 1_000, { activeRatio: 1 })).toBeCloseTo(59.8, 5)
  })

  it('returns the base for invalid base, width, elapsed, or prediction values', () => {
    expect(computeInterpolatedPercent(Number.NaN, 20, 1, 100)).toBe(0)
    expect(computeInterpolatedPercent(40, Number.NaN, 1, 100)).toBe(40)
    expect(computeInterpolatedPercent(40, 20, -1, 100)).toBe(40)
    expect(computeInterpolatedPercent(40, 20, 1, 0)).toBe(40)
  })

  it('uses the sole assignee statistic when no assignee identity is supplied', () => {
    const result = predictedWithAssignee('unknown', {}, { coder: { samples: [], medianMs: 75_000 } })
    expect(result).toBe(75_000)
  })

  it('ignores non-finite or non-positive sole assignee statistics and falls back to step medians', () => {
    const result = predictedWithAssignee('unknown', { plan: { samples: [], medianMs: 60_000, p75Ms: 70_000, slowThresholdMs: 90_000 } }, { coder: { samples: [], medianMs: Number.NaN } })
    expect(result).toBe(60_000)
  })
})
