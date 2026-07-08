'use client'

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import type { CostByDay } from '@/lib/types/run'
import { format, parseISO } from 'date-fns'
import { formatCost } from '@/lib/utils'

interface CostPerDayChartProps {
  data: CostByDay[]
}

export function CostPerDayChart({ data }: CostPerDayChartProps) {
  const formatted = data.map((d) => ({
    ...d,
    label: format(parseISO(d.date), 'MMM d'),
  }))

  return (
    <ResponsiveContainer width="100%" height={200}>
      <AreaChart data={formatted}>
        <defs>
          <linearGradient id="costGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="oklch(0.65 0.20 250)" stopOpacity={0.3} />
            <stop offset="95%" stopColor="oklch(0.65 0.20 250)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis
          dataKey="label"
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
          formatter={(v: number) => [formatCost(v), 'cost']}
          cursor={{ stroke: 'oklch(0.25 0.010 250)' }}
        />
        <Area
          type="monotone"
          dataKey="cost"
          stroke="oklch(0.65 0.20 250)"
          strokeWidth={2}
          fill="url(#costGradient)"
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}
