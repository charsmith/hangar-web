'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Activity, CheckCircle, DollarSign, Play, TrendingUp } from 'lucide-react'
import { useModelStats, useRuns, useStats } from '@/lib/api'
import { formatCost } from '@/lib/utils'
import { parseDashboardWindow, getDashboardWindowLabel, hasCharterData, hasCostData, hasRunData, type DashboardWindow } from '@/lib/utils/dashboardWindow'
import { RecentRunsTable } from '@/components/runs/RecentRunsTable'
import { RunsPerDayChart } from '@/components/charts/RunsPerDayChart'
import { CostPerDayChart } from '@/components/charts/CostPerDayChart'
import { RunsByCharterChart } from '@/components/charts/RunsByCharterChart'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { ModelBreakdownSection } from '@/components/dashboard/ModelBreakdownSection'
import { TimeWindowSelector } from '@/components/dashboard/TimeWindowSelector'

interface KpiCardProps {
  label: string
  value: string | number
  icon: React.ReactNode
  loading?: boolean
  accent?: string
}
function KpiCard({ label, value, icon, loading, accent = 'oklch(0.65 0.20 250)' }: KpiCardProps) {
  return <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
    <div className="mb-3 flex items-center justify-between"><span className="text-xs font-medium uppercase tracking-wider text-[oklch(0.58_0.010_250)]">{label}</span><span style={{ color: accent }}>{icon}</span></div>
    {loading ? <Skeleton className="h-8 w-20" /> : <div className="text-2xl font-semibold tabular-nums text-[oklch(0.95_0.005_250)]">{value}</div>}
  </div>
}
function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4"><h3 className="mb-4 text-sm font-medium text-[oklch(0.95_0.005_250)]">{title}</h3>{children}</div>
}
function NoData({ window }: { window: DashboardWindow }) {
  const label = getDashboardWindowLabel(window)
  return <div className="flex h-48 items-center justify-center text-sm text-[oklch(0.40_0.010_250)]">{window === 'all' ? 'No data for all time' : `No data for the last ${label}`}</div>
}

export function DashboardContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const rawWindow = searchParams.get('window')
  const window = parseDashboardWindow(rawWindow)
  const { data: stats, isLoading, error } = useStats(window)
  const { data: modelData, isLoading: modelLoading, error: modelError } = useModelStats(window)
  // Keep this request intentionally global and unscoped; Recent Runs is not window-filtered.
  useRuns({ page: 1, page_size: 10 })
  const updateWindow = (next: DashboardWindow): void => {
    if (next === window) return
    const params = new URLSearchParams(searchParams.toString())
    params.set('window', String(next))
    router.replace(`?${params.toString()}`, { scroll: false })
  }
  const clearWindow = (): void => {
    if (rawWindow === null) return
    const params = new URLSearchParams(searchParams.toString())
    params.delete('window')
    const value = params.toString()
    router.replace(value ? `?${value}` : '?', { scroll: false })
  }

  return <div className="space-y-6 p-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-semibold text-[oklch(0.95_0.005_250)]">Dashboard</h1><p className="mt-0.5 text-sm text-[oklch(0.58_0.010_250)]">Overview of charter run activity for {getDashboardWindowLabel(window)}</p></div>
      <TimeWindowSelector value={window} onChange={updateWindow} onClear={clearWindow} />
    </div>

    {error && <div role="alert" className="rounded-lg border border-[oklch(0.65_0.22_27)]/50 bg-[oklch(0.65_0.22_27/0.1)] p-3 text-sm text-[oklch(0.80_0.16_27)]">Failed to load dashboard stats.</div>}
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
      <KpiCard label="Total runs" value={stats?.totalRuns ?? 0} icon={<TrendingUp className="h-4 w-4" />} loading={isLoading} />
      <KpiCard label="Runs today" value={stats?.runsToday ?? 0} icon={<Activity className="h-4 w-4" />} loading={isLoading} accent="oklch(0.80 0.17 80)" />
      <KpiCard label="Success rate" value={stats ? `${stats.successRate.toFixed(1)}%` : '—'} icon={<CheckCircle className="h-4 w-4" />} loading={isLoading} accent="oklch(0.72 0.17 150)" />
      <KpiCard label="Total cost" value={stats ? formatCost(stats.totalCost) : '—'} icon={<DollarSign className="h-4 w-4" />} loading={isLoading} />
      <KpiCard label="Active now" value={stats?.activeRuns ?? 0} icon={<Play className="h-4 w-4" />} loading={isLoading} accent={stats?.activeRuns ? 'oklch(0.65 0.20 250)' : 'oklch(0.40 0.010 250)'} />
    </div>

    {isLoading && <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><Skeleton className="h-56" /><Skeleton className="h-56" /></div>}
    {stats && !isLoading && <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title={`Runs per day (${getDashboardWindowLabel(window)})`}>{hasRunData(stats.runsByDay) ? <RunsPerDayChart data={stats.runsByDay} /> : <NoData window={window} />}</ChartCard>
        <ChartCard title={`Cost per day (${getDashboardWindowLabel(window)})`}>{hasCostData(stats.costByDay) ? <CostPerDayChart data={stats.costByDay} /> : <NoData window={window} />}</ChartCard>
      </div>
      <ChartCard title={`Top charters (${getDashboardWindowLabel(window)})`}>{hasCharterData(stats.runsByCharter) ? <RunsByCharterChart data={stats.runsByCharter} /> : <NoData window={window} />}</ChartCard>
    </>}

    <ModelBreakdownSection window={window} modelData={modelData} modelLoading={modelLoading} modelError={modelError} />
    <div><h2 className="mb-3 text-sm font-medium text-[oklch(0.95_0.005_250)]">Recent runs</h2><RecentRunsTable /></div>
  </div>
}

export default DashboardContent
