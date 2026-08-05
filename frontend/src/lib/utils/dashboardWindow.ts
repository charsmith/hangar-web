import type { CostByDay, ModelCostByDayEntry, ModelUsageStat, RunsByCharter, RunsByDay } from '@/lib/types/run'

export const DASHBOARD_WINDOWS = [7, 14, 30] as const
export type DashboardWindow = (typeof DASHBOARD_WINDOWS)[number]
export const DEFAULT_DASHBOARD_WINDOW: DashboardWindow = 14
export const DASHBOARD_DAY_MS = 86_400_000

export function isDashboardWindow(value: unknown): value is DashboardWindow {
  return value === 7 || value === 14 || value === 30
}

export function parseDashboardWindow(value: string | null | undefined): DashboardWindow {
  if (value === '7') return 7
  if (value === '14') return 14
  if (value === '30') return 30
  return DEFAULT_DASHBOARD_WINDOW
}

export interface DashboardWindowBounds {
  start: Date
  end: Date
}

export function getDashboardWindowBounds(days: DashboardWindow, now = new Date()): DashboardWindowBounds {
  const end = new Date(now.getTime())
  const today = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()))
  return { start: new Date(today.getTime() - (days - 1) * DASHBOARD_DAY_MS), end }
}

export function buildDashboardDateBuckets(days: DashboardWindow, now = new Date()): string[] {
  const { start } = getDashboardWindowBounds(days, now)
  return Array.from({ length: days }, (_, index) =>
    new Date(start.getTime() + index * DASHBOARD_DAY_MS).toISOString().slice(0, 10)
  )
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
