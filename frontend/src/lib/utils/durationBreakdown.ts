import type { DisplayStatus, RunDurationBreakdown } from '@/lib/types/run'
import { isValidTimestamp } from './runTiming'

export interface DurationIntervalInput {
  startedAt: unknown
  completedAt: unknown
}

export interface DurationBreakdownInput {
  status: DisplayStatus
  started: unknown
  completed: unknown
  nowMs: number
  processingIntervals?: readonly DurationIntervalInput[]
  reportedProcessingMs?: number
}

interface Interval { start: number; end: number }

const ACTIVE_STATUSES = new Set<DisplayStatus>(['starting', 'running', 'suspended'])
const TERMINAL_STATUSES = new Set<DisplayStatus>(['completed', 'failed', 'killed', 'partial', 'rejected'])

function timestamp(value: unknown): number | null {
  if (!isValidTimestamp(value)) return null
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : null
}

function unavailable(): RunDurationBreakdown {
  return {
    wallClockMs: null, processingMs: null, idleMs: null,
    wallClockQuality: 'unavailable', processingQuality: 'unavailable', idleQuality: 'unavailable',
    wallClockSource: 'none', processingSource: 'none', idleSource: 'none',
  }
}

function validIntervals(values: readonly DurationIntervalInput[] | undefined): Interval[] {
  if (!values) return []
  return values.flatMap((value) => {
    const start = timestamp(value.startedAt)
    const end = timestamp(value.completedAt)
    if (start === null || end === null || end < start) return []
    return [{ start, end }]
  })
}

function mergedDuration(intervals: Interval[]): number {
  if (intervals.length === 0) return 0
  const sorted = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end)
  let start = sorted[0].start
  let end = sorted[0].end
  let total = 0
  for (const interval of sorted.slice(1)) {
    if (interval.start <= end) {
      end = Math.max(end, interval.end)
    } else {
      total += end - start
      start = interval.start
      end = interval.end
    }
  }
  return total + end - start
}

export function deriveRunDurationBreakdown(input: DurationBreakdownInput): RunDurationBreakdown {
  const result = unavailable()
  const started = timestamp(input.started)
  const completed = timestamp(input.completed)
  let wallStart: number | null = null
  let wallEnd: number | null = null
  let wallQuality: 'exact' | 'heuristic' | 'unavailable' = 'unavailable'

  // Completion always wins, including for an otherwise active status.
  if (started !== null && completed !== null && completed >= started) {
    wallStart = started
    wallEnd = completed
    wallQuality = 'exact'
  } else if (started !== null && completed === null && ACTIVE_STATUSES.has(input.status) && Number.isFinite(input.nowMs) && input.nowMs >= started) {
    wallStart = started
    wallEnd = input.nowMs
    wallQuality = 'heuristic'
  } else if (TERMINAL_STATUSES.has(input.status)) {
    // Terminal runs without a valid completion must never grow with current time.
    wallStart = null
    wallEnd = null
  }

  if (wallStart !== null && wallEnd !== null) {
    result.wallClockMs = wallEnd - wallStart
    result.wallClockQuality = wallQuality
    result.wallClockSource = 'manifest'
  }

  const rawIntervals = validIntervals(input.processingIntervals)
  let intervals = rawIntervals
  if (wallStart !== null && wallEnd !== null) {
    intervals = rawIntervals.flatMap((interval) => {
      const start = Math.max(interval.start, wallStart as number)
      const end = Math.min(interval.end, wallEnd as number)
      return end >= start ? [{ start, end }] : []
    })
  }

  let processing: number | null = intervals.length > 0 ? mergedDuration(intervals) : null
  let source: 'task-ledger' | 'member-usage' | 'none' = intervals.length > 0 ? 'task-ledger' : 'none'
  if (processing === null && typeof input.reportedProcessingMs === 'number' && Number.isFinite(input.reportedProcessingMs) && input.reportedProcessingMs >= 0) {
    processing = input.reportedProcessingMs
    source = 'member-usage'
  }
  if (processing !== null && result.wallClockMs !== null) processing = Math.min(processing, result.wallClockMs)
  if (processing !== null) {
    result.processingMs = Math.max(0, processing)
    result.processingQuality = 'heuristic'
    result.processingSource = source
  }
  if (result.wallClockMs !== null && processing !== null) {
    result.idleMs = Math.max(0, result.wallClockMs - result.processingMs!)
    result.idleQuality = 'heuristic'
    result.idleSource = source
  }
  return result
}
