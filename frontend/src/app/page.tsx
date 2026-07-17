'use client'

import { useStats } from '@/lib/api'
import { formatCost } from '@/lib/utils'
import { RecentRunsTable } from '@/components/runs/RecentRunsTable'
import { RunsPerDayChart } from '@/components/charts/RunsPerDayChart'
import { CostPerDayChart } from '@/components/charts/CostPerDayChart'
import { RunsByCharterChart } from '@/components/charts/RunsByCharterChart'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { Activity, TrendingUp, DollarSign, CheckCircle, Play } from 'lucide-react'
import { ModelBreakdownSection } from '@/components/dashboard/ModelBreakdownSection'

interface KpiCardProps {
  label: string
  value: string | number
  icon: React.ReactNode
  loading?: boolean
  accent?: string
}

function KpiCard({ label, value, icon, loading, accent = 'oklch(0.65 0.20 250)' }: KpiCardProps) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-xs text-[oklch(0.58_0.010_250)] uppercase tracking-wider font-medium">{label}</span>
        <span style={{ color: accent }}>{icon}</span>
      </div>
      {loading ? (
        <Skeleton className="h-8 w-20" />
      ) : (
        <div className="text-2xl font-semibold tabular-nums text-[oklch(0.95_0.005_250)]">{value}</div>
      )}
    </div>
  )
}

function ChartCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
      <h3 className="text-sm font-medium text-[oklch(0.95_0.005_250)] mb-4">{title}</h3>
      {children}
    </div>
  )
}

export default function DashboardPage() {
  const { data: stats, isLoading } = useStats()

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[oklch(0.95_0.005_250)]">Dashboard</h1>
        <p className="text-sm text-[oklch(0.58_0.010_250)] mt-0.5">
          Overview of all charter run activity
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <KpiCard
          label="Total runs"
          value={stats?.totalRuns ?? 0}
          icon={<TrendingUp className="w-4 h-4" />}
          loading={isLoading}
        />
        <KpiCard
          label="Runs today"
          value={stats?.runsToday ?? 0}
          icon={<Activity className="w-4 h-4" />}
          loading={isLoading}
          accent="oklch(0.80 0.17 80)"
        />
        <KpiCard
          label="Success rate"
          value={stats ? `${stats.successRate.toFixed(1)}%` : '—'}
          icon={<CheckCircle className="w-4 h-4" />}
          loading={isLoading}
          accent="oklch(0.72 0.17 150)"
        />
        <KpiCard
          label="Total cost"
          value={stats ? formatCost(stats.totalCost) : '—'}
          icon={<DollarSign className="w-4 h-4" />}
          loading={isLoading}
          accent="oklch(0.65 0.20 250)"
        />
        <KpiCard
          label="Active now"
          value={stats?.activeRuns ?? 0}
          icon={<Play className="w-4 h-4" />}
          loading={isLoading}
          accent={stats?.activeRuns ? 'oklch(0.65 0.20 250)' : 'oklch(0.40 0.010 250)'}
        />
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Runs per day (last 14 days)">
          {stats?.runsByDay.length ? (
            <RunsPerDayChart data={stats.runsByDay} />
          ) : (
            <div className="h-48 flex items-center justify-center text-[oklch(0.40_0.010_250)] text-sm">
              No data yet
            </div>
          )}
        </ChartCard>
        <ChartCard title="Cost per day (last 14 days)">
          {stats?.costByDay.length ? (
            <CostPerDayChart data={stats.costByDay} />
          ) : (
            <div className="h-48 flex items-center justify-center text-[oklch(0.40_0.010_250)] text-sm">
              No data yet
            </div>
          )}
        </ChartCard>
      </div>

      {stats?.runsByCharter && stats.runsByCharter.length > 0 && (
        <ChartCard title="Top charters (last 30 days)">
          <RunsByCharterChart data={stats.runsByCharter} />
        </ChartCard>
      )}

      <ModelBreakdownSection />

      {/* Recent runs */}
      <div>
        <h2 className="text-sm font-medium text-[oklch(0.95_0.005_250)] mb-3">Recent runs</h2>
        <RecentRunsTable />
      </div>
    </div>
  )
}
