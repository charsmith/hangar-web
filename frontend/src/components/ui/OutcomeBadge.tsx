import { cn } from '@/lib/utils'
import type { RunOutcome } from '@/lib/types/run'

interface OutcomeBadgeProps {
  outcome?: RunOutcome
  className?: string
}

const OUTCOME_STYLES: Record<RunOutcome, string> = {
  success:   'bg-[oklch(0.72_0.17_150/0.15)] text-[oklch(0.72_0.17_150)] border border-[oklch(0.72_0.17_150/0.3)]',
  completed: 'bg-[oklch(0.72_0.17_150/0.15)] text-[oklch(0.72_0.17_150)] border border-[oklch(0.72_0.17_150/0.3)]',
  error:     'bg-[oklch(0.65_0.22_27/0.15)] text-[oklch(0.65_0.22_27)] border border-[oklch(0.65_0.22_27/0.3)]',
  rejected:  'bg-[oklch(0.65_0.22_27/0.15)] text-[oklch(0.65_0.22_27)] border border-[oklch(0.65_0.22_27/0.3)]',
  partial:   'bg-[oklch(0.80_0.17_80/0.15)] text-[oklch(0.80_0.17_80)] border border-[oklch(0.80_0.17_80/0.3)]',
  running:   'bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.65_0.20_250)] border border-[oklch(0.65_0.20_250/0.3)] animate-pulse',
}

const OUTCOME_LABEL: Record<RunOutcome, string> = {
  success:   'success',
  completed: 'completed',
  error:     'error',
  rejected:  'rejected',
  partial:   'partial',
  running:   'running',
}

export function OutcomeBadge({ outcome, className }: OutcomeBadgeProps) {
  const resolved = outcome ?? 'running'
  return (
    <span
      className={cn(
        'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium',
        OUTCOME_STYLES[resolved],
        className
      )}
    >
      {OUTCOME_LABEL[resolved]}
    </span>
  )
}
