'use client'

import * as Tooltip from '@radix-ui/react-tooltip'
import { formatCost, formatTokens } from '@/lib/utils'
import type { RunUsage } from '@/lib/types/run'

interface CostDisplayProps {
  cost: number
  usage?: RunUsage
  className?: string
}

export function CostDisplay({ cost, usage, className }: CostDisplayProps) {
  const formatted = formatCost(cost)

  if (!usage || !usage.total) {
    return <span className={className ?? 'text-sm tabular-nums'}>{formatted}</span>
  }

  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <span className={`cursor-help underline decoration-dotted decoration-[oklch(0.58_0.010_250)] ${className ?? 'text-sm tabular-nums'}`}>
            {formatted}
          </span>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="z-50 rounded-[var(--radius-md)] bg-[oklch(0.13_0.015_250)] border border-[oklch(0.25_0.010_250)] p-3 text-xs shadow-lg space-y-1.5"
            sideOffset={4}
          >
            <div className="font-medium text-[oklch(0.95_0.005_250)] mb-2">Cost breakdown</div>
            <div className="flex gap-4 text-[oklch(0.58_0.010_250)]">
              <div>
                <div className="text-[oklch(0.95_0.005_250)]">{formatTokens(usage.total.input)}</div>
                <div>input</div>
              </div>
              <div>
                <div className="text-[oklch(0.95_0.005_250)]">{formatTokens(usage.total.output)}</div>
                <div>output</div>
              </div>
              {usage.total.cacheRead > 0 && (
                <div>
                  <div className="text-[oklch(0.95_0.005_250)]">{formatTokens(usage.total.cacheRead)}</div>
                  <div>cache read</div>
                </div>
              )}
              <div>
                <div className="text-[oklch(0.95_0.005_250)]">{usage.total.turns}</div>
                <div>turns</div>
              </div>
            </div>
            <Tooltip.Arrow className="fill-[oklch(0.25_0.010_250)]" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  )
}
