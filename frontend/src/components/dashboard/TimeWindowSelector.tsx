'use client'

import { cn } from '@/lib/utils'
import { DASHBOARD_WINDOWS, type DashboardWindow } from '@/lib/utils/dashboardWindow'

export interface TimeWindowSelectorProps {
  value: DashboardWindow
  onChange: (value: DashboardWindow) => void
  onClear: () => void
}

export function TimeWindowSelector({ value, onChange, onClear }: TimeWindowSelectorProps) {
  return (
    <div className="flex items-center gap-1" aria-label="Dashboard time window">
      {DASHBOARD_WINDOWS.map((days) => {
        const label = days === 'all' ? 'All Time' : `${days}D`
        return (
        <button
          key={days}
          type="button"
          aria-label={label}
          aria-pressed={value === days}
          onClick={() => { if (value !== days) onChange(days) }}
          onKeyDown={(event) => {
            if ((event.key === 'Enter' || event.key === ' ') && value !== days) {
              event.preventDefault()
              onChange(days)
            }
          }}
          className={cn(
            'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[oklch(0.65_0.20_250)]',
            value === days
              ? 'border-[oklch(0.65_0.20_250)] bg-[oklch(0.65_0.20_250/0.15)] text-[oklch(0.85_0.05_250)]'
              : 'border-[oklch(0.25_0.010_250)] text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.85_0.005_250)]'
          )}
        >
          {label}
        </button>
        )
      })}
      <button
        type="button"
        aria-label="Clear"
        onClick={onClear}
        className="ml-1 rounded-md px-2 py-1 text-xs text-[oklch(0.58_0.010_250)] hover:text-[oklch(0.85_0.005_250)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[oklch(0.65_0.20_250)]"
      >
        Clear
      </button>
    </div>
  )
}
