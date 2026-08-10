'use client'
import { useState, useEffect } from 'react'
import { formatDurationMs } from '@/lib/utils'
import { cn } from '@/lib/utils'

interface LiveDurationDisplayProps {
  startedAt: string
  remainingMs?: number | null
  className?: string
}

export function LiveDurationDisplay({ startedAt, remainingMs, className }: LiveDurationDisplayProps) {
  const startedMs = Date.parse(startedAt)
  const validStart = Number.isFinite(startedMs)
  const [elapsedMs, setElapsedMs] = useState(() => validStart ? Math.max(0, Date.now() - startedMs) : null)

  useEffect(() => {
    if (!validStart) return undefined
    const id = setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedMs))
    }, 1_000)
    return () => clearInterval(id)
  }, [startedAt, startedMs, validStart])

  const validRemaining = typeof remainingMs === 'number' && Number.isFinite(remainingMs) && remainingMs >= 0
  const etaLabel = validRemaining && remainingMs! > 0
    ? `~${formatDurationMs(remainingMs!)} left`
    : validRemaining && remainingMs === 0
    ? 'finishing…'
    : null

  return (
    <span suppressHydrationWarning data-testid="live-duration" className={cn('text-sm tabular-nums', className)}>
      {elapsedMs === null ? '—' : formatDurationMs(elapsedMs)}
      {etaLabel && (
        <span className="ml-1 text-xs text-[oklch(0.58_0.010_250)]">({etaLabel})</span>
      )}
    </span>
  )
}
