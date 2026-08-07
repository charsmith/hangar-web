import fs from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installRunFixtures, tempDir, writeManifest } from '../test-fs'

vi.mock('server-only', () => ({}))
let root: string
const originalEnv = { ...process.env }
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-07-20T00:30:00.000Z')); vi.resetModules(); root = tempDir(); installRunFixtures(root); process.env.AGENT_TEAMS_DIR = root })
afterEach(() => { vi.useRealTimers(); process.env = { ...originalEnv }; fs.rmSync(root, { recursive: true, force: true }) })

describe('model statistics UTC date windows', () => {
  it('returns exactly 14 ascending UTC date buckets, including the current UTC day', async () => {
    const { getModelStats } = await import('@/lib/data/models')
    const result = getModelStats()
    expect(result.costByDay).toHaveLength(14)
    const dates = result.costByDay.map((entry: { date: string }) => entry.date)
    expect(dates).toEqual([...dates].sort())
    expect(dates.at(-1)).toBe('2026-07-20')
  })

  it('assigns a run just after UTC midnight to the new UTC date rather than local date', async () => {
    writeManifest(root, 'utc', 'boundary', {
      charter: 'utc', run_id: 'boundary', kind: 'team', task: 'boundary', started: '2026-07-20T00:01:00.000Z',
      completed: '2026-07-20T00:02:00.000Z', outcome: 'success',
      usage: { total_cost: 1, per_agent: [{ agent: 'a', model: 'model', cost: 1, turns: 1 }] },
    })
    const { getModelStats } = await import('@/lib/data/models')
    const dates = getModelStats().costByDay
    expect(dates.find((entry: { date: string }) => entry.date === '2026-07-20')).toBeTruthy()
  })

  it.each([7, 14, 30] as const)('supports an explicit %s-day UTC projection with zero-filled rows', async (days) => {
    const { getModelStats } = await import('@/lib/data/models')
    const result = getModelStats(days)
    expect(result.costByDay).toHaveLength(days)
    expect(result.costByDay.at(-1)?.date).toBe('2026-07-20')
  })

  it('excludes an exactly thirty-calendar-day-old UTC-start model from explicit thirty-day totals', async () => {
    writeManifest(root, 'utc', 'old-boundary', {
      charter: 'utc', run_id: 'old-boundary', kind: 'team', task: 'old boundary', started: '2026-06-20T00:00:00.000Z',
      completed: '2026-06-20T00:01:00.000Z', outcome: 'success',
      usage: { total_cost: 8, per_agent: [{ agent: 'a', model: 'model', cost: 8, turns: 1 }] },
    })
    const { getModelStats } = await import('@/lib/data/models')
    expect(getModelStats(30).models.find((entry: { model: string }) => entry.model === 'model')).toBeUndefined()
  })

  it('builds All Time from the oldest valid run UTC date and assigns offset records by UTC day', async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(root, { recursive: true })
    writeManifest(root, 'utc-all', 'old', {
      charter: 'utc-all', run_id: 'old', kind: 'team', task: 'old', started: '2026-07-17T23:30:00-04:00',
      completed: '2026-07-18T00:00:00Z', outcome: 'success', usage: { total_cost: 2, per_agent: [] },
    })
    writeManifest(root, 'utc-all', 'new', {
      charter: 'utc-all', run_id: 'new', kind: 'team', task: 'new', started: '2026-07-19T20:00:00-04:00',
      completed: '2026-07-20T00:10:00Z', outcome: 'success',
      usage: { total_cost: 3, per_agent: [{ agent: 'a', model: 'model', cost: 3, turns: 1 }] },
    })
    const { getModelStats } = await import('@/lib/data/models')
    const result = getModelStats('all' as never)
    expect(result.costByDay.map((entry: { date: string }) => entry.date)).toEqual(['2026-07-18', '2026-07-19', '2026-07-20'])
    expect(result.costByDay.at(-1)?.costs).toEqual([{ model: 'model', cost: 3 }])
  })

  it('returns empty All Time arrays when every model record is invalid or in the future', async () => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(root, { recursive: true })
    for (const [id, started] of [['invalid', '2026-02-30T00:00:00Z'], ['future', '2026-07-21T00:00:00Z']]) {
      writeManifest(root, 'utc-all', id, {
        charter: 'utc-all', run_id: id, kind: 'team', task: id, started, completed: started, outcome: 'success',
        usage: { total_cost: 2, per_agent: [{ agent: 'a', model: 'model', cost: 2, turns: 1 }] },
      })
    }
    const { getModelStats } = await import('@/lib/data/models')
    expect(getModelStats('all' as never)).toEqual({ models: [], costByDay: [] })
  })
})
