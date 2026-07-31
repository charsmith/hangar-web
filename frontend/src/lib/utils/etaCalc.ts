import type { TaskSubtask, StepStats, AssigneeStats } from '@/lib/types/task'
import { normalizeStepLabel } from './normalizeStepLabel'
import { isValidTimestamp } from './runTiming'

export interface ETAInput {
  subtasks: TaskSubtask[]
  stepStats: StepStats
  assigneeStats?: AssigneeStats   // NEW
  /** Median total run duration for this charter — used as fallback before any steps complete. */
  runMedianMs?: number | null
  /** ISO string of when the run started — used with runMedianMs to estimate remaining time. */
  runStarted?: string
}

export interface ETAResult {
  medianTotalMs: number
  paceMultiplier: number
  /**
   * Estimated ms remaining for pending/running subtasks.
   * 0 when all subtasks are done or failed.
   */
  remainingMs: number
  /**
   * false only when there are zero completed subtasks with both timing fields.
   * true even when all subtasks are done (remainingMs will be 0).
   */
  hasData: boolean
}

export function computeETA(input: ETAInput): ETAResult {
  const { subtasks, stepStats } = input

  const timedCompleted = subtasks.filter((s) => {
    if (s.status !== 'done' || !isValidTimestamp(s.started_at) || !isValidTimestamp(s.completed_at)) return false
    const duration = Date.parse(s.completed_at) - Date.parse(s.started_at)
    return Number.isFinite(duration) && duration >= 0
  })

  if (timedCompleted.length === 0) {
    // Fall back to overall charter run median when no step-level data is available yet
    if (input.runMedianMs && Number.isFinite(input.runMedianMs) && input.runMedianMs >= 0 && isValidTimestamp(input.runStarted)) {
      const elapsedMs = Date.now() - Date.parse(input.runStarted)
      const remainingMs = Math.max(0, input.runMedianMs - elapsedMs)
      return { medianTotalMs: input.runMedianMs, paceMultiplier: 1, remainingMs, hasData: true }
    }
    return { medianTotalMs: 0, paceMultiplier: 1, remainingMs: 0, hasData: false }
  }

  // Pace multiplier: average of (actual / historical_median) for completed timed steps
  const paceFactors: number[] = []
  for (const s of timedCompleted) {
    const stat = stepStats[normalizeStepLabel(s.step)]
    if (!stat || !Number.isFinite(stat.medianMs) || stat.medianMs <= 0) continue
    const actual = Date.parse(s.completed_at!) - Date.parse(s.started_at!)
    const factor = actual / stat.medianMs
    if (Number.isFinite(factor) && factor >= 0) paceFactors.push(factor)
  }

  // hasData: requires at least one completed timed subtask with matching step stats
  if (paceFactors.length === 0) {
    return { medianTotalMs: 0, paceMultiplier: 1, remainingMs: 0, hasData: false }
  }

  const paceMultiplier = paceFactors.reduce((sum, f) => sum + f, 0) / paceFactors.length

  // Remaining: sum medians for pending/running steps × pace
  const remaining = subtasks.filter((s) => s.status === 'pending' || s.status === 'running')
  const remainingMs = remaining.reduce((sum, s) => {
    const normalizedStep = normalizeStepLabel(s.step)
    const stepMs = stepStats[normalizedStep]?.medianMs
    const assigneeMs = input.assigneeStats?.[s.assignee]?.medianMs
    const statMs = (stepMs !== undefined && Number.isFinite(stepMs) && stepMs >= 0)
      ? stepMs
      : (assigneeMs !== undefined && Number.isFinite(assigneeMs) && assigneeMs >= 0 ? assigneeMs : 0)
    return sum + (statMs * paceMultiplier)
  }, 0)

  // Historical median total = sum of all step medians
  const medianTotalMs = subtasks.reduce((sum, s) => {
    const normalizedStep = normalizeStepLabel(s.step)
    const stepMs = stepStats[normalizedStep]?.medianMs
    const assigneeMs = input.assigneeStats?.[s.assignee]?.medianMs
    const ms = (stepMs !== undefined && Number.isFinite(stepMs) && stepMs >= 0)
      ? stepMs
      : (assigneeMs !== undefined && Number.isFinite(assigneeMs) && assigneeMs >= 0 ? assigneeMs : 0)
    return sum + ms
  }, 0)

  return { medianTotalMs, paceMultiplier, remainingMs, hasData: true }
}

/**
 * Simplified ETA estimate for the runs list — uses average step median × remaining steps.
 * Returns null when done >= total or when stepStats has no data.
 */
export function estimateRemainingMs(
  done: number,
  total: number,
  stepStats: StepStats
): number | null {
  if (done >= total) return null
  const medians = Object.values(stepStats).map((s) => s.medianMs)
  if (medians.length === 0) return null
  const avgMedian = medians.reduce((sum, m) => sum + m, 0) / medians.length
  const remaining = total - done
  return avgMedian * remaining
}
