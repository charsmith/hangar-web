import { useId } from 'react'
import { formatDurationMs, cn } from '@/lib/utils'
import type { RunDurationBreakdown } from '@/lib/types/run'

interface DurationDisplayProps {
  durationMs?: number
  breakdown?: RunDurationBreakdown
  descriptionId?: string
  /** Optional context for a wall-clock heuristic shown in list/detail consumers. */
  estimateLabel?: 'Snapshot estimate' | 'Live estimate'
  className?: string
}

function safeDuration(value: number | null | undefined): string {
  return value != null && Number.isFinite(value) && value >= 0 ? formatDurationMs(value) : 'unavailable'
}

function qualitySuffix(quality: RunDurationBreakdown['wallClockQuality']): string {
  return quality === 'heuristic' ? ' (estimated)' : ''
}

export function DurationDisplay({ durationMs, breakdown, descriptionId, estimateLabel, className }: DurationDisplayProps) {
  const generatedId = useId()
  const id = descriptionId ?? `duration-breakdown-${generatedId.replace(/:/g, '')}`
  const fallbackWall = durationMs != null && Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : null
  const value: RunDurationBreakdown = breakdown ?? {
    wallClockMs: fallbackWall,
    processingMs: null,
    idleMs: null,
    wallClockQuality: fallbackWall === null ? 'unavailable' : 'exact',
    processingQuality: 'unavailable',
    idleQuality: 'unavailable',
    wallClockSource: fallbackWall === null ? 'none' : 'manifest',
    processingSource: 'none',
    idleSource: 'none',
  }
  const wall = `Total wall-clock: ${safeDuration(value.wallClockMs)}${qualitySuffix(value.wallClockQuality)}`
  const processing = `Active processing: ${safeDuration(value.processingMs)}${qualitySuffix(value.processingQuality)}`
  const idle = `Idle: ${safeDuration(value.idleMs)}${qualitySuffix(value.idleQuality)}`
  return (
    <span className={cn('text-sm tabular-nums', className)} aria-describedby={id}>
      <span>{value.wallClockMs === null ? '—' : safeDuration(value.wallClockMs)}</span>
      {estimateLabel && value.wallClockQuality === 'heuristic' && (
        <span className="ml-1 text-xs text-[oklch(0.58_0.010_250)]">{estimateLabel}</span>
      )}
      <dl id={id} aria-label="Run duration breakdown" className="mt-1 space-y-0.5 text-left text-xs text-[oklch(0.58_0.010_250)]">
        <div><dt className="sr-only">Total wall-clock</dt><dd aria-label={wall}>{wall}</dd></div>
        <div><dt className="sr-only">Active processing</dt><dd aria-label={processing}>{processing}</dd></div>
        <div><dt className="sr-only">Idle</dt><dd aria-label={idle}>{idle}</dd></div>
      </dl>
    </span>
  )
}
