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
})
