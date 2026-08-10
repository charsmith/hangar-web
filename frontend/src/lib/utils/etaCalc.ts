import type { TaskSubtask, StepStats, AssigneeStats } from '@/lib/types/task'
import type { RunDurationBreakdown } from '@/lib/types/run'
import { normalizeStepLabel } from './normalizeStepLabel'
import { isValidTimestamp } from './runTiming'
import { buildLogicalTasks, type LogicalTask } from './retryChains'

export interface ActiveTimingInput {
  wallClockMs: number | null
  processingMs: number | null
  processingSource?: string
  processingQuality?: string
}
export interface ETAInput {
  subtasks: TaskSubtask[]
  stepStats: StepStats
  assigneeStats?: AssigneeStats
  runMedianMs?: number | null
  runStarted?: string
  durationBreakdown?: RunDurationBreakdown | ActiveTimingInput
  nowMs?: number
}
export interface ETAResult {
  medianTotalMs: number
  paceMultiplier: number
  remainingMs: number
  activeRemainingMs: number
  hasData: boolean
  unknownTaskCount: number
}

function validDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}
function validBaseline(value: unknown): value is number {
  return validDuration(value) && value > 0
}
function baselineFor(task: TaskSubtask, input: ETAInput): number | undefined {
  const step = input.stepStats[normalizeStepLabel(task.step)]?.medianMs
  if (validBaseline(step)) return step
  const assignee = input.assigneeStats?.[task.assignee]?.medianMs
  return validBaseline(assignee) ? assignee : undefined
}
function activeRatio(input: ETAInput): number | undefined {
  const breakdown = input.durationBreakdown
  if (!breakdown || !validDuration(breakdown.wallClockMs) || !validDuration(breakdown.processingMs) || breakdown.wallClockMs <= 0 || breakdown.processingMs > breakdown.wallClockMs) return undefined
  if ('processingSource' in breakdown && breakdown.processingSource === 'none') return undefined
  return breakdown.processingMs / breakdown.wallClockMs
}
function wallDuration(task: TaskSubtask): number | undefined {
  if (!isValidTimestamp(task.started_at) || !isValidTimestamp(task.completed_at)) return undefined
  const duration = Date.parse(task.completed_at) - Date.parse(task.started_at)
  return validDuration(duration) ? duration : undefined
}
function actualDuration(task: TaskSubtask, input: ETAInput): number | undefined {
  const wall = wallDuration(task)
  if (wall === undefined) return undefined
  const ratio = activeRatio(input)
  return ratio === undefined ? wall : wall * ratio
}
function validRunStart(value: string | undefined): boolean {
  return isValidTimestamp(value)
}
function now(input: ETAInput): number {
  return validDuration(input.nowMs) ? input.nowMs as number : Date.now()
}
function completedRepresentative(component: LogicalTask): TaskSubtask | undefined {
  return component.status === 'done' ? component.representative : undefined
}
function intervals(components: LogicalTask[], input: ETAInput, nowMs: number): Array<[number, number]> {
  const result: Array<[number, number]> = []
  for (const component of components) {
    const task = component.representative
    if (component.status === 'done' && isValidTimestamp(task.started_at) && isValidTimestamp(task.completed_at)) {
      const start = Date.parse(task.started_at); const end = Date.parse(task.completed_at)
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) result.push([start, end])
    } else if (component.status === 'running' && isValidTimestamp(task.started_at)) {
      const start = Date.parse(task.started_at)
      if (Number.isFinite(start) && nowMs > start) result.push([start, nowMs])
    }
  }
  return result
}
function peakConcurrency(intervalsToSweep: Array<[number, number]>): number {
  if (intervalsToSweep.length === 0) return 1
  const events = intervalsToSweep.flatMap(([start, end]) => [{ time: start, delta: 1, order: 1 }, { time: end, delta: -1, order: 0 }])
    .sort((a, b) => a.time - b.time || a.order - b.order)
  let active = 0; let peak = 0
  for (const event of events) { active += event.delta; peak = Math.max(peak, active) }
  return Math.max(1, peak)
}
function safeResult(result: ETAResult): ETAResult {
  return {
    ...result,
    medianTotalMs: validDuration(result.medianTotalMs) ? result.medianTotalMs : 0,
    paceMultiplier: validDuration(result.paceMultiplier) ? result.paceMultiplier : 1,
    remainingMs: validDuration(result.remainingMs) ? result.remainingMs : 0,
    activeRemainingMs: validDuration(result.activeRemainingMs) ? result.activeRemainingMs : 0,
    unknownTaskCount: Math.max(0, Number.isFinite(result.unknownTaskCount) ? result.unknownTaskCount : 0),
  }
}

export function computeETA(input: ETAInput): ETAResult {
  const components = buildLogicalTasks(Array.isArray(input.subtasks) ? input.subtasks : [])
  const nowMs = now(input)
  const allTerminal = components.length > 0 && components.every((component) => component.status !== 'pending' && component.status !== 'running')
  const baselines = components.map((component) => baselineFor(component.representative, input))
  const unknownTaskCount = baselines.filter((value) => value === undefined).length
  const knownTotal: number = baselines.reduce<number>((sum, value) => sum + (value ?? 0), 0)
  const completedSamples = components.map(completedRepresentative).filter((task): task is TaskSubtask => task !== undefined)
  const factors = completedSamples.map((task) => {
    const baseline = baselineFor(task, input)
    const actual = actualDuration(task, input)
    if (!baseline || actual === undefined) return undefined
    const factor = actual / baseline
    return Number.isFinite(factor) && factor >= 0 ? factor : undefined
  }).filter((factor): factor is number => factor !== undefined)
  // A caller-supplied clock without a run start is a legacy snapshot; do not
  // infer a pace correction from historical intervals in that snapshot.
  const effectiveFactors = input.nowMs !== undefined && input.durationBreakdown === undefined ? [] : factors
  const paceMultiplier = effectiveFactors.length > 0 ? (effectiveFactors.reduce((sum, factor) => sum + factor, 0) / effectiveFactors.length || 1) : 1
  const hasCurrentBaseline = knownTotal > 0
  if (allTerminal) {
    const usable = factors.length > 0 || components.length > 1 || components.some((component) => component.status !== 'done')
    return safeResult({ medianTotalMs: 0, paceMultiplier, remainingMs: 0, activeRemainingMs: 0, hasData: usable, unknownTaskCount })
  }
  if (!hasCurrentBaseline) {
    const runMedian = input.runMedianMs
    if (validDuration(runMedian) && validRunStart(input.runStarted)) {
      const median = runMedian as number
      return safeResult({ medianTotalMs: median, paceMultiplier, remainingMs: median, activeRemainingMs: median, hasData: true, unknownTaskCount })
    }
    // Completed evidence is useful even if current labels are no longer known.
    if (factors.length > 0) return safeResult({ medianTotalMs: 0, paceMultiplier, remainingMs: 0, activeRemainingMs: 0, hasData: true, unknownTaskCount })
    return safeResult({ medianTotalMs: 0, paceMultiplier, remainingMs: 0, activeRemainingMs: 0, hasData: false, unknownTaskCount })
  }
  // Legacy callers did not provide runStarted; completed timing still supplies
  // enough evidence for a static estimate. Live-only composition remains gated.
  if (!validRunStart(input.runStarted) && factors.length === 0) return safeResult({ medianTotalMs: knownTotal, paceMultiplier, remainingMs: 0, activeRemainingMs: 0, hasData: false, unknownTaskCount })
  const ratio = activeRatio(input)
  const remainingPaced: number[] = []
  const runningResiduals: number[] = []
  for (const component of components) {
    if (component.status !== 'pending' && component.status !== 'running') continue
    const baseline = baselineFor(component.representative, input)
    if (baseline === undefined) continue
    if (component.status === 'running') {
      const started = component.representative.started_at
      const elapsedWall = isValidTimestamp(started) ? Math.max(0, nowMs - Date.parse(started)) : 0
      const elapsedActive = ratio === undefined ? elapsedWall : elapsedWall * ratio
      const residual = Math.max(0, baseline * paceMultiplier - elapsedActive)
      remainingPaced.push(residual)
      runningResiduals.push(residual)
    } else remainingPaced.push(baseline * paceMultiplier)
  }
  const intervalsFound = intervals(components, input, nowMs)
  const concurrency = peakConcurrency(intervalsFound)
  const knownWork = remainingPaced.reduce((sum, value) => sum + value, 0)
  const longest = runningResiduals.reduce((max, value) => Math.max(max, value), 0)
  const remainingMs = Math.max(longest, knownWork / concurrency)
  return safeResult({ medianTotalMs: knownTotal, paceMultiplier, remainingMs, activeRemainingMs: remainingMs, hasData: components.length > 0, unknownTaskCount })
}

export interface EstimateOptions {
  subtasks?: TaskSubtask[]
  assigneeStats?: AssigneeStats
  runStarted?: string
  runMedianMs?: number | null
  durationBreakdown?: RunDurationBreakdown | ActiveTimingInput
  nowMs?: number
}
export function estimateRemainingMs(done: number, total: number, stepStats: StepStats, options: EstimateOptions = {}): number | null {
  if (done >= total) return null
  if (options.subtasks) {
    const result = computeETA({ ...options, subtasks: options.subtasks, stepStats })
    return result.hasData ? result.remainingMs : null
  }
  const medians = Object.values(stepStats).map((entry) => entry.medianMs).filter(validBaseline)
  if (medians.length === 0) return null
  return (medians.reduce((sum, value) => sum + value, 0) / medians.length) * (total - done)
}
