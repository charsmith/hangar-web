'use client'

import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from 'recharts'
import type { ModelUsageStat } from '@/lib/types/run'
import { formatCost } from '@/lib/utils'

interface DisplayModel extends ModelUsageStat {
  costShare: number
  color: string
}

interface CostByModelDonutChartProps {
  displayModels: DisplayModel[]
}

export function CostByModelDonutChart({ displayModels }: CostByModelDonutChartProps) {
  const data = displayModels.map((m) => ({ name: m.model, value: m.cost, color: m.color }))

  return (
    <figure role="img" aria-label="Donut chart showing cost share by model">
      <ResponsiveContainer width="100%" height={220}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={60}
            outerRadius={90}
            strokeWidth={0}
          >
            {data.map((entry, i) => (
              <Cell key={`cell-${i}`} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip
            contentStyle={{
              background: 'oklch(0.13 0.015 250)',
              border: '1px solid oklch(0.25 0.010 250)',
              borderRadius: '6px',
              color: 'oklch(0.95 0.005 250)',
              fontSize: 12,
            }}
            formatter={(v: number) => [formatCost(v), 'cost']}
          />
        </PieChart>
      </ResponsiveContainer>
    </figure>
  )
}
