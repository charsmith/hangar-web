import type { CostByDay, ModelCostByDayEntry, ModelUsageStat, RunsByCharter, RunsByDay } from '@/lib/types/run'
import type { DashboardWindow } from '@/lib/types/run'

export type { DashboardWindow } from '@/lib/types/run'
export const DASHBOARD_WINDOWS = [7, 14, 30, 'all'] as const satisfies readonly DashboardWindow[]
export const DEFAULT_DASHBOARD_WINDOW: DashboardWindow = 14
export const DASHBOARD_DAY_MS = 86_400_000
export const MAX_DASHBOARD_BUCKETS = 3_660

export function isDashboardWindow(value: unknown): value is DashboardWindow {
  return value === 7 || value === 14 || value === 30 || value === 'all'
}

export function parseDashboardWindow(value: string | null | undefined): DashboardWindow {
  if (value === '7') return 7
  if (value === '14') return 14
  if (value === '30') return 30
  if (value === 'all') return 'all'
  return DEFAULT_DASHBOARD_WINDOW
}

export interface DashboardWindowBounds {
  start: Date
  end: Date
}

export function getDashboardWindowBounds(
  window: DashboardWindow,
  now = new Date(),
  oldestStartedAtMs?: number,
): DashboardWindowBounds {
  const end = new Date(now.getTime())
  const today = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()))
  if (window === 'all') {
    const oldest = typeof oldestStartedAtMs === 'number' && Number.isFinite(oldestStartedAtMs) && Number.isFinite(new Date(oldestStartedAtMs).getTime())
      ? new Date(oldestStartedAtMs)
      : today
    const oldestDay = new Date(Date.UTC(oldest.getUTCFullYear(), oldest.getUTCMonth(), oldest.getUTCDate()))
    const capStart = new Date(today.getTime() - (MAX_DASHBOARD_BUCKETS - 1) * DASHBOARD_DAY_MS)
    return { start: oldestDay < capStart ? capStart : oldestDay, end }
  }
  return { start: new Date(today.getTime() - (window - 1) * DASHBOARD_DAY_MS), end }
}

export function buildDashboardDateBuckets(
  window: DashboardWindow,
  now = new Date(),
  oldestStartedAtMs?: number,
): string[] {
  if (window === 'all' && (typeof oldestStartedAtMs !== 'number' || !Number.isFinite(oldestStartedAtMs) || !Number.isFinite(new Date(oldestStartedAtMs).getTime()))) return []
  const { start } = getDashboardWindowBounds(window, now, oldestStartedAtMs)
  const endDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const count = Math.min(
    window === 'all' ? Math.floor((endDay.getTime() - start.getTime()) / DASHBOARD_DAY_MS) + 1 : window,
    MAX_DASHBOARD_BUCKETS,
  )
  return Array.from({ length: Math.max(0, count) }, (_, index) =>
    new Date(start.getTime() + index * DASHBOARD_DAY_MS).toISOString().slice(0, 10)
  )
}

export function getDashboardWindowLabel(window: DashboardWindow): string {
  return window === 'all' ? 'all time' : `${window} days`
}

export function hasRunData(days: Pick<RunsByDay, 'total'>[]): boolean {
  return days.some((day) => day.total > 0)
}
export function hasCostData(days: Pick<CostByDay, 'cost'>[]): boolean {
  return days.some((day) => day.cost !== 0)
}
export function hasCharterData(rows: Pick<RunsByCharter, 'charter'>[]): boolean {
  return rows.length > 0
}
export function hasModelData(rows: Pick<ModelUsageStat, 'model'>[]): boolean {
  return rows.length > 0
}
export function hasModelDailyCost(days: Pick<ModelCostByDayEntry, 'costs'>[]): boolean {
  return days.some((day) => day.costs.some((entry) => entry.cost !== 0))
}
