import { formatDurationMs } from '@/lib/utils'
import { cn } from '@/lib/utils'

interface DurationDisplayProps {
  durationMs?: number
  className?: string
}

export function DurationDisplay({ durationMs, className }: DurationDisplayProps) {
  if (durationMs == null || !Number.isFinite(durationMs) || durationMs < 0) {
    return <span className={cn('text-sm text-[oklch(0.58_0.010_250)]', className)}>—</span>
  }
  return (
    <span className={cn('text-sm tabular-nums', className)}>
      {formatDurationMs(durationMs)}
    </span>
  )
}
