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
  const [elapsedMs, setElapsedMs] = useState(() => Date.now() - Date.parse(startedAt))

  useEffect(() => {
    const id = setInterval(() => {
      setElapsedMs(Date.now() - Date.parse(startedAt))
    }, 1_000)
    return () => clearInterval(id)
  }, [startedAt])

  const etaLabel =
    remainingMs != null && remainingMs > 0
      ? `~${formatDurationMs(remainingMs)} left`
      : remainingMs === 0
      ? 'finishing…'
      : null

  return (
    <span suppressHydrationWarning data-testid="live-duration" className={cn('text-sm tabular-nums', className)}>
      {formatDurationMs(elapsedMs)}
      {etaLabel && (
        <span className="ml-1 text-xs text-[oklch(0.58_0.010_250)]">({etaLabel})</span>
      )}
    </span>
  )
}
