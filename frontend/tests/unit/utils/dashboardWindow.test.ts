import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DASHBOARD_WINDOW,
  DASHBOARD_WINDOWS,
  buildDashboardDateBuckets,
  getDashboardWindowBounds,
  hasCharterData,
  hasCostData,
  hasModelDailyCost,
  hasModelData,
  hasRunData,
  parseDashboardWindow,
  isDashboardWindow,
  MAX_DASHBOARD_BUCKETS,
  getDashboardWindowLabel,
} from '@/lib/utils/dashboardWindow'

describe('dashboard window parsing and UTC boundaries', () => {
  it('resolves a missing URL value to the canonical fourteen-day window', () => {
    expect(DEFAULT_DASHBOARD_WINDOW).toBe(14)
    expect(parseDashboardWindow(null)).toBe(14)
    expect(parseDashboardWindow('')).toBe(14)
  })

  it.each(['7', '14', '30'])('accepts only the supported %s-day URL value', (value) => {
    expect(parseDashboardWindow(value)).toBe(Number(value))
    expect(isDashboardWindow(Number(value))).toBe(true)
  })

  it.each(['0', '-7', '7.0', '7.5', '31', ' 7', '7 '])(
    'rejects unsupported or non-canonical URL value %s without coercion',
    (value) => {
      expect(parseDashboardWindow(value)).toBe(14)
      if (!['7.0', '7.5', ' 7', '7 '].includes(value)) {
        expect(isDashboardWindow(Number(value))).toBe(false)
      }
    }
  )

  it('defines an inclusive oldest UTC-midnight boundary and an exclusive captured end instant', () => {
    const now = new Date('2026-07-20T15:42:11.123Z')
    const bounds = getDashboardWindowBounds(7, now)
    expect(bounds.start.toISOString()).toBe('2026-07-14T00:00:00.000Z')
    expect(bounds.end.toISOString()).toBe(now.toISOString())
    expect(bounds.start.getTime()).toBeLessThan(bounds.end.getTime())
  })

  it('includes exact start and excludes exact end, future, invalid, and non-finite timestamps', () => {
    const now = new Date('2026-07-20T15:42:11.123Z')
    const { start, end } = getDashboardWindowBounds(7, now)
    const isInWindow = (timestamp: string) => {
      const time = Date.parse(timestamp)
      return Number.isFinite(time) && time >= start.getTime() && time < end.getTime()
    }
    expect(isInWindow(start.toISOString())).toBe(true)
    expect(isInWindow(end.toISOString())).toBe(false)
    expect(isInWindow('2026-07-20T16:00:00.000Z')).toBe(false)
    expect(isInWindow('not-a-timestamp')).toBe(false)
    expect(isInWindow('2026-07-20T00:00:00.000+99:00')).toBe(false)
  })

  it('converts offset timestamps to their UTC instant before date bucketing', () => {
    const now = new Date('2026-07-20T15:00:00.000Z')
    const dates = buildDashboardDateBuckets(7, now)
    expect(dates).toHaveLength(7)
    expect(dates).toEqual([
      '2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17',
      '2026-07-18', '2026-07-19', '2026-07-20',
    ])
    expect(new Date('2026-07-20T01:30:00-04:00').toISOString().slice(0, 10)).toBe('2026-07-20')
  })

  it.each([7, 14, 30] as const)('returns exactly %s ascending UTC buckets including today', (days) => {
    const dates = buildDashboardDateBuckets(days, new Date('2026-07-20T00:00:00Z'))
    expect(dates).toHaveLength(days)
    expect(dates).toEqual([...dates].sort())
    expect(dates.at(-1)).toBe('2026-07-20')
    expect(DASHBOARD_WINDOWS).toContain(days)
  })

  it("accepts the canonical 'all' window without coercing it to a numeric value", () => {
    expect(DASHBOARD_WINDOWS).toEqual([7, 14, 30, 'all'])
    expect(isDashboardWindow('all')).toBe(true)
    expect(parseDashboardWindow('all')).toBe('all')
    expect(isDashboardWindow('ALL')).toBe(false)
    expect(parseDashboardWindow('all ')).toBe(14)
  })

  it('computes All Time bounds from the oldest explicit timestamp and normalizes both dates to UTC', () => {
    const now = new Date('2026-07-20T15:42:11.123Z')
    const bounds = getDashboardWindowBounds('all', now, Date.parse('2026-07-18T23:30:00-04:00'))
    expect(bounds.start.toISOString()).toBe('2026-07-19T00:00:00.000Z')
    expect(bounds.end.toISOString()).toBe(now.toISOString())
  })

  it('returns ascending zero-filled All Time buckets from the oldest UTC day through today', () => {
    expect(buildDashboardDateBuckets('all', new Date('2026-07-20T12:00:00Z'), Date.parse('2026-07-17T23:30:00-04:00'))).toEqual([
      '2026-07-18', '2026-07-19', '2026-07-20',
    ])
  })

  it('returns no All Time buckets when the oldest timestamp is missing, invalid, or non-finite', () => {
    expect(buildDashboardDateBuckets('all', new Date('2026-07-20T00:00:00Z'))).toEqual([])
    expect(buildDashboardDateBuckets('all', new Date('2026-07-20T00:00:00Z'), Number.NaN)).toEqual([])
    expect(buildDashboardDateBuckets('all', new Date('2026-07-20T00:00:00Z'), Infinity)).toEqual([])
  })

  it('caps ancient All Time projections while retaining the newest displayed day', () => {
    const dates = buildDashboardDateBuckets('all', new Date('2026-07-20T00:00:00Z'), Date.parse('1900-01-01T00:00:00Z'))
    expect(dates).toHaveLength(MAX_DASHBOARD_BUCKETS)
    expect(dates.at(-1)).toBe('2026-07-20')
    expect(dates).toEqual([...dates].sort())
  })

  it.each([[7, '7 days'], [14, '14 days'], [30, '30 days'], ['all', 'all time']] as const)(
    'returns the canonical prose label for %s', (window, label) => {
      expect(getDashboardWindowLabel(window)).toBe(label)
    }
  )
})

describe('dashboard zero-data predicates', () => {
  it('distinguishes populated run and cost buckets from zero-filled buckets', () => {
    const days = [{ date: '2026-07-20', total: 0 }]
    expect(hasRunData(days)).toBe(false)
    expect(hasRunData([{ ...days[0], total: 1 }])).toBe(true)
    expect(hasCostData([{ date: '2026-07-20', cost: 0 }])).toBe(false)
    expect(hasCostData([{ date: '2026-07-20', cost: 0.01 }])).toBe(true)
  })

  it('uses collection presence for charter/model data, not zero-filled day length', () => {
    expect(hasCharterData([])).toBe(false)
    expect(hasCharterData([{ charter: 'build', count: 1, successRate: 100 }])).toBe(true)
    expect(hasModelData([])).toBe(false)
    expect(hasModelData([{ model: 'Zero Cost', cost: 0 }])).toBe(true)
  })

  it('detects whether at least one model day has a non-zero cost', () => {
    expect(hasModelDailyCost([{ date: '2026-07-20', costs: [] }])).toBe(false)
    expect(hasModelDailyCost([{ date: '2026-07-20', costs: [{ model: 'Zero Cost', cost: 0 }] }])).toBe(false)
    expect(hasModelDailyCost([{ date: '2026-07-20', costs: [{ model: 'Sonnet', cost: 1 }] }])).toBe(true)
  })
})
