'use client'

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { format, parseISO } from 'date-fns'
import type { DashboardWindow, ModelCostByDayEntry, ModelUsageStat } from '@/lib/types/run'
import { formatCost } from '@/lib/utils'
import { getDashboardWindowLabel } from '@/lib/utils/dashboardWindow'

interface DisplayModel extends ModelUsageStat {
  costShare: number
  color: string
}

interface CostByModelStackedChartProps {
  costByDay: ModelCostByDayEntry[]
  displayModels: DisplayModel[]
  window?: DashboardWindow
}

export function CostByModelStackedChart({ costByDay, displayModels, window = 14 }: CostByModelStackedChartProps) {
  const namedModels = displayModels.filter((m) => m.model !== 'Other')
  const hasOther = displayModels.some((m) => m.model === 'Other')
  const namedModelNames = new Set(namedModels.map((m) => m.model))

  const data = costByDay.map((day) => {
    const row: Record<string, number | string> = {
      date: format(parseISO(day.date), 'MMM d'),
    }
    // Initialize all model keys to 0
    for (const m of displayModels) {
      row[m.model] = 0
    }
    // Accumulate costs
    for (const { model, cost } of day.costs) {
      if (namedModelNames.has(model)) {
        row[model] = ((row[model] as number) ?? 0) + cost
      } else if (hasOther) {
        row['Other'] = ((row['Other'] as number) ?? 0) + cost
      }
    }
    return row
  })

  return (
    <figure role="img" aria-label={`Stacked bar chart showing cost per day by model over ${getDashboardWindowLabel(window)}`}>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data}>
          <XAxis
            dataKey="date"
            tick={{ fill: 'oklch(0.58 0.010 250)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: 'oklch(0.58 0.010 250)', fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => formatCost(v)}
            width={50}
          />
          <Tooltip
            contentStyle={{
              background: 'oklch(0.13 0.015 250)',
              border: '1px solid oklch(0.25 0.010 250)',
              borderRadius: '6px',
              color: 'oklch(0.95 0.005 250)',
              fontSize: 12,
            }}
            formatter={(v: number) => [formatCost(v)]}
            cursor={{ fill: 'oklch(0.18 0.010 250)' }}
          />
          {displayModels.map((m) => (
            <Bar key={m.model} dataKey={m.model} stackId="cost" fill={m.color} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  )
}
