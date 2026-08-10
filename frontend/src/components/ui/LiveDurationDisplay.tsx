'use client'
import { useEffect, useId, useState } from 'react'
import { formatDurationMs, cn } from '@/lib/utils'
import type { RunDurationBreakdown } from '@/lib/types/run'

interface LiveDurationDisplayProps {
  startedAt: string
  remainingMs?: number | null
  breakdown?: RunDurationBreakdown
  descriptionId?: string
  className?: string
}

function safe(value: number | null | undefined): string {
  return value != null && Number.isFinite(value) && value >= 0 ? formatDurationMs(value).replace('.0s', 's') : 'unavailable'
}
function suffix(quality: RunDurationBreakdown['processingQuality']): string {
  return quality === 'heuristic' ? ' (estimated)' : ''
}

export function LiveDurationDisplay({ startedAt, remainingMs, breakdown, descriptionId, className }: LiveDurationDisplayProps) {
  const startedMs = Date.parse(startedAt)
  const validStart = Number.isFinite(startedMs)
  const generatedId = useId()
  const id = descriptionId ?? `live-duration-breakdown-${generatedId.replace(/:/g, '')}`
  const [elapsedMs, setElapsedMs] = useState<number | null>(() => validStart ? Math.max(0, Date.now() - startedMs) : null)

  useEffect(() => {
    if (!validStart) return undefined
    const intervalId = setInterval(() => setElapsedMs(Math.max(0, Date.now() - startedMs)), 1_000)
    return () => globalThis.clearInterval?.(intervalId)
  }, [startedAt, startedMs, validStart])

  const validRemaining = typeof remainingMs === 'number' && Number.isFinite(remainingMs) && remainingMs >= 0
  const etaLabel = validRemaining && remainingMs! > 0
    ? `~${formatDurationMs(remainingMs!)} left`
    : validRemaining && remainingMs === 0 ? 'finishing…' : null
  const hasBreakdown = breakdown !== undefined
  const wall = `Total wall-clock: ${safe(elapsedMs)} (estimated)`
  const processing = `Active processing: ${safe(breakdown?.processingMs)}${suffix(breakdown?.processingQuality ?? 'unavailable')}`
  const idle = `Idle: ${safe(breakdown?.idleMs)}${suffix(breakdown?.idleQuality ?? 'unavailable')}`

  return (
    <span suppressHydrationWarning data-testid="live-duration" className={cn('text-sm tabular-nums', className)} aria-describedby={id}>
      <span>{elapsedMs === null ? '—' : formatDurationMs(elapsedMs)}</span>
      {validStart && <span className="ml-1 text-xs text-[oklch(0.58_0.010_250)]">Live estimate</span>}
      {etaLabel && <span className="ml-1 text-xs text-[oklch(0.58_0.010_250)]">({etaLabel})</span>}
      <dl id={id} aria-label="Run duration breakdown" className="mt-1 space-y-0.5 text-left text-xs text-[oklch(0.58_0.010_250)]">
        {hasBreakdown && <>
          <div><dt className="sr-only">Total wall-clock</dt><dd aria-label={wall}>{wall}</dd></div>
          <div><dt className="sr-only">Active processing</dt><dd aria-label={processing}>{processing}</dd></div>
          <div><dt className="sr-only">Idle</dt><dd aria-label={idle}>{idle}</dd></div>
        </>}
      </dl>
    </span>
  )
}
