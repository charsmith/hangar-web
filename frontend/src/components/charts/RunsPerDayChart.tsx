'use client'

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts'
import type { RunsByDay } from '@/lib/types/run'
import { format, parseISO } from 'date-fns'

interface RunsPerDayChartProps {
  data: RunsByDay[]
}

export function RunsPerDayChart({ data }: RunsPerDayChartProps) {
  const formatted = data.map((d) => ({
    ...d,
    label: format(parseISO(d.date), 'MMM d'),
  }))

  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={formatted} barSize={12} barGap={2}>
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
          allowDecimals={false}
          width={30}
        />
        <Tooltip
          contentStyle={{
            background: 'oklch(0.13 0.015 250)',
            border: '1px solid oklch(0.25 0.010 250)',
            borderRadius: '6px',
            color: 'oklch(0.95 0.005 250)',
            fontSize: 12,
          }}
          cursor={{ fill: 'oklch(0.18 0.010 250)' }}
        />
        <Legend wrapperStyle={{ fontSize: 12, color: 'oklch(0.58 0.010 250)' }} />
        <Bar dataKey="success" stackId="a" fill="oklch(0.72 0.17 150)" name="success" radius={[0, 0, 0, 0]} />
        <Bar dataKey="partial" stackId="a" fill="oklch(0.80 0.17 80)" name="partial" />
        <Bar dataKey="error" stackId="a" fill="oklch(0.65 0.22 27)" name="error" />
        <Bar dataKey="running" stackId="a" fill="oklch(0.65 0.20 250)" name="running" radius={[2, 2, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  )
}
