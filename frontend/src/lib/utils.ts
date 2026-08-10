import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { intervalToDuration } from 'date-fns'

/** Tailwind class merger */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

/** Format a cost number as $X.XX */
export function formatCost(cost: number): string {
  if (cost === 0) return '$0.00'
  if (cost < 0.01) return '<$0.01'
  return `$${cost.toFixed(2)}`
}

/** Format elapsed milliseconds as a human-readable string */
export function formatDurationMs(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`

  const duration = intervalToDuration({ start: 0, end: ms })
  const parts: string[] = []
  if (duration.hours) parts.push(`${duration.hours}h`)
  if (duration.minutes) parts.push(`${duration.minutes}m`)
  if (duration.seconds && !duration.hours) parts.push(`${duration.seconds}s`)
  return parts.join(' ') || '0s'
}

/** Truncate a string to maxLen with ellipsis */
export function truncate(str: string, maxLen: number): string {
  if (str.length <= maxLen) return str
  return str.slice(0, maxLen - 1) + '…'
}

/** Format a run_id for display (first 8 chars) */
export function shortRunId(runId: string): string {
  return runId.slice(0, 8)
}

/** Stable, collision-resistant DOM id for a run's accessible duration description. */
export function durationDescriptionId(charter: string, runId: string): string {
  return `duration-${encodeURIComponent(charter)}-${encodeURIComponent(runId)}`
}

/** Format token counts (e.g. 1234 → "1.2k") */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`
  return `${(n / 1_000_000).toFixed(2)}M`
}

/** Convert an ISO date string to a relative description like "2h ago" */
export function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const diffSec = Math.floor(diffMs / 1000)
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  return `${diffDay}d ago`
}
