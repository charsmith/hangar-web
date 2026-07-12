'use client'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import type { RunsByDay } from '@/lib/types/run'
import { format, parseISO } from 'date-fns'
export function RunsPerDayChart({ data }: { data: RunsByDay[] }) {
  const formatted = data.map((day) => ({ ...day, label: format(parseISO(day.date), 'MMM d') }))
  const bars = [
    ['starting', 'oklch(0.7 0.15 250)'],
    ['running', 'oklch(0.6 0.2 250)'],
    ['suspended', 'oklch(0.75 0.15 80)'],
    ['completed', 'oklch(0.72 0.17 150)'],
    ['failed', 'oklch(0.65 0.22 27)'],
    ['killed', 'oklch(0.5 0.18 27)'],
    ['partial', 'oklch(0.8 0.17 80)'],
    ['rejected', 'oklch(0.6 0.18 20)'],
  ] as const
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={formatted} barSize={12}>
        <XAxis dataKey="label" axisLine={false} tickLine={false} />
        <YAxis axisLine={false} tickLine={false} allowDecimals={false} width={30} />
        <Tooltip
          contentStyle={{
            background: 'oklch(0.13 0.015 250)',
            border: '1px solid oklch(0.25 0.010 250)',
            borderRadius: 6,
          }}
        />
        <Legend />
        {bars.map(([key, fill]) => (
          <Bar key={key} dataKey={key} stackId="lifecycle" fill={fill} name={key} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  )
}
