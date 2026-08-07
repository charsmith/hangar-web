'use client'

import { useState } from 'react'
import { useModelStats } from '@/lib/api'
import type { ModelStats } from '@/lib/types/run'
import { Skeleton } from '@/components/ui/SkeletonCard'
import { CostByModelDonutChart } from '@/components/charts/CostByModelDonutChart'
import { CostByModelStackedChart } from '@/components/charts/CostByModelStackedChart'
import { formatCost } from '@/lib/utils'
import type { DashboardWindow, ModelUsageStat } from '@/lib/types/run'
import { getDashboardWindowLabel, hasModelDailyCost } from '@/lib/utils/dashboardWindow'

// ─── Types ────────────────────────────────────────────────────────────────────

interface DisplayModel extends ModelUsageStat {
  costShare: number  // fraction 0–1
  color: string
}

// ─── Constants ────────────────────────────────────────────────────────────────

const MODEL_COLORS = [
  'oklch(0.65 0.20 250)',
  'oklch(0.72 0.17 150)',
  'oklch(0.80 0.17 80)',
  'oklch(0.72 0.17 300)',
  'oklch(0.65 0.20 0)',
  'oklch(0.72 0.17 200)',
  'oklch(0.72 0.17 30)',
] as const

const OTHER_COLOR = 'oklch(0.35 0.010 250)'

// ─── Pure helpers ─────────────────────────────────────────────────────────────

export function buildDisplayModels(models: ModelUsageStat[], maxNamed = 7): DisplayModel[] {
  const totalCost = models.reduce((sum, m) => sum + m.cost, 0)
  const namedModels = models.slice(0, maxNamed)
  const otherModels = models.slice(maxNamed)

  const displayModels: DisplayModel[] = namedModels.map((m, i) => ({
    ...m,
    costShare: totalCost === 0 ? 0 : m.cost / totalCost,
    color: MODEL_COLORS[i] ?? OTHER_COLOR,
  }))

  if (otherModels.length > 0) {
    const otherCost = otherModels.reduce((sum, m) => sum + m.cost, 0)
    displayModels.push({
      model: 'Other',
      rawModel: 'other',
      runs: otherModels.reduce((sum, m) => sum + m.runs, 0),
      turns: otherModels.reduce((sum, m) => sum + m.turns, 0),
      inputTokens: otherModels.reduce((sum, m) => sum + m.inputTokens, 0),
      outputTokens: otherModels.reduce((sum, m) => sum + m.outputTokens, 0),
      cacheReadTokens: otherModels.reduce((sum, m) => sum + m.cacheReadTokens, 0),
      cacheWriteTokens: otherModels.reduce((sum, m) => sum + m.cacheWriteTokens, 0),
      totalTokens: otherModels.reduce((sum, m) => sum + m.totalTokens, 0),
      cost: otherCost,
      costShare: totalCost === 0 ? 0 : otherCost / totalCost,
      color: OTHER_COLOR,
    })
  }

  return displayModels
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`
  return String(n)
}

// ─── KPI Cards ────────────────────────────────────────────────────────────────

function ModelKpiCards({ displayModels }: { displayModels: DisplayModel[] }) {
  const top3 = displayModels.slice(0, 3)
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {top3.map((m) => (
        <div
          key={m.model}
          className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4"
        >
          <div className="flex items-center gap-2 mb-2">
            <span
              className="text-base leading-none"
              style={{ color: m.color }}
              aria-hidden="true"
            >●</span>
            <span className="text-sm font-medium text-[oklch(0.95_0.005_250)] truncate">
              {m.cost === 0 ? null : m.model}
            </span>
          </div>
          <div className="text-xl font-semibold tabular-nums text-[oklch(0.95_0.005_250)]">
            {formatCost(m.cost)}
          </div>
          <div className="text-xs text-[oklch(0.58_0.010_250)] mt-0.5">
            {(m.costShare * 100).toFixed(1)}% of total · {m.runs} run{m.runs !== 1 ? 's' : ''}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── Table ────────────────────────────────────────────────────────────────────

type SortKey = 'cost' | 'runs' | 'turns' | 'totalTokens' | 'inputTokens' | 'outputTokens'
type SortDir = 'asc' | 'desc'

export interface ModelBreakdownTableProps {
  models: DisplayModel[]
  view: 'cost' | 'tokens'
  onViewChange?: (v: 'cost' | 'tokens') => void
}

export function ModelBreakdownTable({ models, view: initialView }: ModelBreakdownTableProps) {
  const [view, setView] = useState<'cost' | 'tokens'>(initialView)
  const [sortKey, setSortKey] = useState<SortKey>('cost')
  const [sortDir, setSortDir] = useState<SortDir>('desc')

  function handleSort(key: SortKey): void {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortKey(key)
      setSortDir('desc')
    }
  }

  function ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
    if (sortKey !== key) return 'none'
    return sortDir === 'asc' ? 'ascending' : 'descending'
  }

  function sortIcon(key: SortKey): string {
    if (sortKey !== key) return ' ↕'
    return sortDir === 'asc' ? ' ↑' : ' ↓'
  }

  const sorted = [...models].sort((a, b) => {
    const av = a[sortKey] as number
    const bv = b[sortKey] as number
    return sortDir === 'desc' ? bv - av : av - bv
  })

  const thClass =
    'cursor-pointer select-none px-3 py-2 text-left text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider whitespace-nowrap'
  const thStaticClass =
    'px-3 py-2 text-left text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider whitespace-nowrap'

  return (
    <div>
      {/* View toggle */}
      <div className="flex gap-2 mb-3">
        <button
          onClick={() => setView('cost')}
          className={`text-xs px-3 py-1 rounded-md border transition-colors ${
            view === 'cost'
              ? 'border-[oklch(0.65_0.20_250)] text-[oklch(0.65_0.20_250)] bg-[oklch(0.65_0.20_250/0.1)]'
              : 'border-[oklch(0.25_0.010_250)] text-[oklch(0.58_0.010_250)]'
          }`}
        >
          Cost
        </button>
        <button
          onClick={() => setView('tokens')}
          className={`text-xs px-3 py-1 rounded-md border transition-colors ${
            view === 'tokens'
              ? 'border-[oklch(0.65_0.20_250)] text-[oklch(0.65_0.20_250)] bg-[oklch(0.65_0.20_250/0.1)]'
              : 'border-[oklch(0.25_0.010_250)] text-[oklch(0.58_0.010_250)]'
          }`}
        >
          Tokens
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[oklch(0.25_0.010_250)]">
              <th
                role="columnheader"
                aria-sort="none"
                className={thStaticClass}
              >
                Model
              </th>
              <th
                role="columnheader"
                aria-sort={ariaSort('runs')}
                tabIndex={0}
                onClick={() => handleSort('runs')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    handleSort('runs')
                  }
                }}
                className={thClass}
              >
                Runs{sortIcon('runs')}
              </th>
              {view === 'cost' ? (
                <>
                  <th
                    role="columnheader"
                    aria-sort={ariaSort('turns')}
                    tabIndex={0}
                    onClick={() => handleSort('turns')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSort('turns')
                      }
                    }}
                    className={thClass}
                  >
                    Turns{sortIcon('turns')}
                  </th>
                  <th
                    role="columnheader"
                    aria-sort={ariaSort('cost')}
                    tabIndex={0}
                    onClick={() => handleSort('cost')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSort('cost')
                      }
                    }}
                    className={thClass}
                  >
                    Cost{sortIcon('cost')}
                  </th>
                  <th
                    role="columnheader"
                    aria-sort="none"
                    className={thStaticClass}
                  >
                    Share
                  </th>
                </>
              ) : (
                <>
                  <th
                    role="columnheader"
                    aria-sort={ariaSort('inputTokens')}
                    tabIndex={0}
                    onClick={() => handleSort('inputTokens')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSort('inputTokens')
                      }
                    }}
                    className={thClass}
                  >
                    Input{sortIcon('inputTokens')}
                  </th>
                  <th
                    role="columnheader"
                    aria-sort={ariaSort('outputTokens')}
                    tabIndex={0}
                    onClick={() => handleSort('outputTokens')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSort('outputTokens')
                      }
                    }}
                    className={thClass}
                  >
                    Output{sortIcon('outputTokens')}
                  </th>
                  <th
                    role="columnheader"
                    aria-sort={ariaSort('totalTokens')}
                    tabIndex={0}
                    onClick={() => handleSort('totalTokens')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        handleSort('totalTokens')
                      }
                    }}
                    className={thClass}
                  >
                    Total{sortIcon('totalTokens')}
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {sorted.map((m) => (
              <tr
                key={m.model}
                className="border-b border-[oklch(0.18_0.010_250)] hover:bg-[oklch(0.15_0.010_250)]"
              >
                <td className="px-3 py-2 text-[oklch(0.95_0.005_250)]">
                  <span>{`● ${m.model}`}</span>
                </td>
                <td className="px-3 py-2 text-[oklch(0.80_0.010_250)] tabular-nums">{m.runs}</td>
                {view === 'cost' ? (
                  <>
                    <td className="px-3 py-2 text-[oklch(0.80_0.010_250)] tabular-nums">{m.turns}</td>
                    <td className="px-3 py-2 text-[oklch(0.95_0.005_250)] tabular-nums font-medium">
                      {formatCost(m.cost)}
                    </td>
                    <td className="px-3 py-2 text-[oklch(0.58_0.010_250)] tabular-nums">
                      {(m.costShare * 100).toFixed(1)}%
                    </td>
                  </>
                ) : (
                  <>
                    <td className="px-3 py-2 text-[oklch(0.80_0.010_250)] tabular-nums">
                      {m.totalTokens === 0 ? '—' : formatTokens(m.inputTokens)}
                    </td>
                    <td className="px-3 py-2 text-[oklch(0.80_0.010_250)] tabular-nums">
                      {m.totalTokens === 0 ? '—' : formatTokens(m.outputTokens)}
                    </td>
                    <td className="px-3 py-2 text-[oklch(0.80_0.010_250)] tabular-nums">
                      {m.totalTokens === 0 ? '—' : formatTokens(m.totalTokens)}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Main Section ─────────────────────────────────────────────────────────────

export interface ModelBreakdownSectionProps {
  window?: DashboardWindow
  modelData?: ModelStats
  modelLoading?: boolean
  modelError?: unknown
}

interface ModelBreakdownViewProps {
  window: DashboardWindow
  data: ModelStats | undefined
  isLoading: boolean
  error: unknown
}

function ModelBreakdownView({ window, data, isLoading, error }: ModelBreakdownViewProps) {

  if (isLoading) {
    return (
      <div data-testid="model-skeleton" className="animate-pulse space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </div>
    )
  }

  if (error) {
    return <div role="alert" className="rounded-lg border border-[oklch(0.65_0.22_27)]/50 bg-[oklch(0.65_0.22_27/0.1)] p-4 text-sm text-[oklch(0.80_0.16_27)]">Failed to load model statistics.</div>
  }
  if (!data) return <></>
  if (data.models.length === 0) {
    return <div className="rounded-lg border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-6 text-center text-sm text-[oklch(0.58_0.010_250)]">{window === 'all' ? 'No model data for all time' : `No model data for the last ${getDashboardWindowLabel(window)}.`}</div>
  }

  const displayModels = buildDisplayModels(data.models)
  const windowLabel = getDashboardWindowLabel(window)

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-medium text-[oklch(0.95_0.005_250)] mb-1">
          Cost by model ({windowLabel})
        </h2>
        <p className="text-xs text-[oklch(0.58_0.010_250)]">
          Aggregated from team and chain runs
        </p>
      </div>

      <ModelKpiCards displayModels={displayModels} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
          <h3 className="text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider mb-3">
            Cost share
          </h3>
          <CostByModelDonutChart displayModels={displayModels} />
        </div>
        <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
          <h3 className="text-xs font-medium text-[oklch(0.58_0.010_250)] uppercase tracking-wider mb-3">
            Daily cost ({windowLabel})
          </h3>
          {hasModelDailyCost(data.costByDay) ? (
            <CostByModelStackedChart costByDay={data.costByDay} displayModels={displayModels} window={window} />
          ) : (
            <div className="flex h-[200px] items-center justify-center text-sm text-[oklch(0.40_0.010_250)]">{window === 'all' ? 'No data for all time' : `No data for the last ${windowLabel}`}</div>
          )}
        </div>
      </div>

      <div className="rounded-[var(--radius-lg)] border border-[oklch(0.25_0.010_250)] bg-[oklch(0.13_0.015_250)] p-4">
        <ModelBreakdownTable models={displayModels} view="cost" />
      </div>
    </div>
  )
}

function ModelBreakdownFetched({ window }: { window: DashboardWindow }) {
  const result = useModelStats(window)
  return <ModelBreakdownView window={window} data={result.data} isLoading={result.isLoading} error={result.error} />
}

export function ModelBreakdownSection({ window = 14, modelData, modelLoading, modelError }: ModelBreakdownSectionProps) {
  if (modelData !== undefined || modelLoading !== undefined || modelError !== undefined) {
    return <ModelBreakdownView window={window} data={modelData} isLoading={modelLoading ?? false} error={modelError} />
  }
  return <ModelBreakdownFetched window={window} />
}
