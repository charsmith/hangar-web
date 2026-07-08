'use client'

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts'
import type { RunsByCharter } from '@/lib/types/run'

interface RunsByCharterChartProps {
  data: RunsByCharter[]
}

export function RunsByCharterChart({ data }: RunsByCharterChartProps) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(180, data.length * 28)}>
      <BarChart data={data} layout="vertical" barSize={14}>
        <XAxis
          type="number"
          tick={{ fill: 'oklch(0.58 0.010 250)', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          allowDecimals={false}
        />
        <YAxis
          type="category"
          dataKey="charter"
          tick={{ fill: 'oklch(0.80 0.005 250)', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={130}
        />
        <Tooltip
          contentStyle={{
            background: 'oklch(0.13 0.015 250)',
            border: '1px solid oklch(0.25 0.010 250)',
            borderRadius: '6px',
            color: 'oklch(0.95 0.005 250)',
            fontSize: 12,
          }}
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          formatter={(v: number, _: string, entry: any) => [
            `${v} runs (${(entry?.payload as RunsByCharter | undefined)?.successRate?.toFixed(0) ?? '?'}% success)`,
            '',
          ]}
          cursor={{ fill: 'oklch(0.18 0.010 250)' }}
        />
        <Bar dataKey="count" radius={[0, 3, 3, 0]}>
          {data.map((entry, i) => (
            <Cell
              key={i}
              fill={
                entry.successRate >= 80
                  ? 'oklch(0.72 0.17 150)'
                  : entry.successRate >= 50
                  ? 'oklch(0.65 0.20 250)'
                  : 'oklch(0.80 0.17 80)'
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}
