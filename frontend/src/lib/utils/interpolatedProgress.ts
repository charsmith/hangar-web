import type { StepStats } from '@/lib/types/task'
import { normalizeStepLabel } from './normalizeStepLabel'

/**
 * Computes the display percentage with within-step interpolation.
 * stepFraction = Math.min(elapsedMs / predictedMs, 0.99)
 * Returns basePercent + stepFraction * stepWidth
 */
export function computeInterpolatedPercent(
  basePercent: number,
  stepWidth: number,
  elapsedMs: number,
  predictedMs: number
): number {
  const stepFraction = Math.min(elapsedMs / predictedMs, 0.99)
  return basePercent + stepFraction * stepWidth
}

/**
 * Returns predicted duration for a step name from stepStats.
 * Falls back to average of all non-zero medians if step absent.
 * Returns null if empty or all medians are zero.
 */
export function getPredictedMs(stepName: string, stepStats: StepStats): number | null {
  const entry = stepStats[normalizeStepLabel(stepName)]
  if (entry && entry.medianMs > 0) return entry.medianMs

  const medians = Object.values(stepStats)
    .map((s) => s.medianMs)
    .filter((m) => m > 0)
  if (medians.length === 0) return null
  return medians.reduce((sum, m) => sum + m, 0) / medians.length
}
