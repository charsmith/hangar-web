import { cn } from '@/lib/utils'
import type { DisplayStatus, ProducerOutcome, RunResult } from '@/lib/types/run'
const BASE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium'
const lifecycleStyles: Record<DisplayStatus, string> = {
  starting: 'animate-pulse border-blue-400/30 bg-blue-400/15 text-blue-300',
  running: 'animate-pulse border-blue-400/30 bg-blue-400/15 text-blue-300',
  suspended: 'border-amber-400/30 bg-amber-400/15 text-amber-300',
  completed: 'border-emerald-400/30 bg-emerald-400/15 text-emerald-300',
  failed: 'border-red-400/30 bg-red-400/15 text-red-300',
  killed: 'border-red-400/30 bg-red-400/15 text-red-300',
  partial: 'border-amber-400/30 bg-amber-400/15 text-amber-300',
  rejected: 'border-red-400/30 bg-red-400/15 text-red-300',
}
const resultStyles: Record<RunResult, string> = {
  success: 'border-emerald-400/30 bg-emerald-400/15 text-emerald-300',
  rejected: 'border-red-400/30 bg-red-400/15 text-red-300',
  failure: 'border-red-400/30 bg-red-400/15 text-red-300',
  partial: 'border-amber-400/30 bg-amber-400/15 text-amber-300',
  unknown: 'border-zinc-400/30 bg-zinc-400/15 text-zinc-300',
}
export function LifecycleBadge({
  status,
  className,
}: {
  status: DisplayStatus
  className?: string
}) {
  return <span className={cn(BASE, lifecycleStyles[status], className)}>{status}</span>
}
export function ResultBadge({ result, className }: { result: RunResult; className?: string }) {
  return <span className={cn(BASE, resultStyles[result], className)}>{result}</span>
}
export function OutcomeBadge({
  outcome,
  className,
}: {
  outcome?: ProducerOutcome | null
  className?: string
}) {
  // merge_failed: amber badge with exact label — not a DisplayStatus, render directly
  if (outcome === 'merge_failed') {
    return (
      <span
        className={cn(BASE, 'border-amber-400/30 bg-amber-400/15 text-amber-300', className)}
      >
        merge failed
      </span>
    )
  }

  const status: DisplayStatus =
    outcome === 'success' || outcome === 'completed'
      ? 'completed'
      : outcome === 'error' || outcome === 'delivery_failed'
        ? 'failed'
        : (outcome ?? 'running')
  return <LifecycleBadge status={status} className={className} />
}
