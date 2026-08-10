import type { StepStats, AssigneeStats } from '@/lib/types/task'
import { normalizeStepLabel } from './normalizeStepLabel'

export interface InterpolationTiming {
  /** Valid active/wall ratio. Zero is meaningful evidence. */
  activeRatio?: number
}

export function computeInterpolatedPercent(
  basePercent: number,
  stepWidth: number,
  elapsedMs: number,
  predictedMs: number,
  timing: InterpolationTiming = {},
): number {
  if (!Number.isFinite(basePercent) || !Number.isFinite(stepWidth) || !Number.isFinite(elapsedMs) || elapsedMs < 0 || !Number.isFinite(predictedMs) || predictedMs <= 0) return Number.isFinite(basePercent) ? basePercent : 0
  const ratio = timing.activeRatio
  const effectiveElapsed = ratio !== undefined && Number.isFinite(ratio) && ratio >= 0 && ratio <= 1 ? elapsedMs * ratio : elapsedMs
  const stepFraction = Math.min(Math.max(0, effectiveElapsed) / predictedMs, 0.99)
  return basePercent + stepFraction * stepWidth
}

export function getPredictedMs(
  stepName: string,
  stepStats: StepStats,
  assigneeStats?: AssigneeStats,
  assignee?: string,
): number | null {
  const entry = stepStats[normalizeStepLabel(stepName)]
  if (entry && Number.isFinite(entry.medianMs) && entry.medianMs > 0) return entry.medianMs
  const role = assignee && assigneeStats?.[assignee]?.medianMs
  if (Number.isFinite(role) && (role as number) > 0) return role as number
  const onlyRole = assigneeStats && Object.values(assigneeStats).length === 1 ? Object.values(assigneeStats)[0]?.medianMs : undefined
  if (Number.isFinite(onlyRole) && (onlyRole as number) > 0) return onlyRole as number
  const medians = Object.values(stepStats).map((entry) => entry.medianMs).filter((median) => Number.isFinite(median) && median > 0)
  if (medians.length === 0) return null
  return medians.reduce((sum, median) => sum + median, 0) / medians.length
}
