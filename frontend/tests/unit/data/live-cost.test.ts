import fs from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir, writeManifest } from '../test-fs'

vi.mock('server-only', () => ({}))
const originalEnv = { ...process.env }
let root: string
beforeEach(() => { vi.resetModules(); root = tempDir(); process.env.AGENT_TEAMS_DIR = root })
afterEach(() => { process.env = { ...originalEnv }; fs.rmSync(root, { recursive: true, force: true }) })

const base = (run_id: string, kind: 'team' | 'chain' = 'team') => ({
  charter: 'c', run_id, task: 'task', kind, started: '2026-07-11T10:00:00Z', completed: null,
  outcome: null, team_state: 'running', usage: { total_cost: 7, per_agent: [] },
  ...(kind === 'chain' ? { steps: [], cost: null } : {}),
})

describe('live team cost semantics', () => {
  it('exposes authoritative total_cost for an active team without summing members', async () => {
    writeManifest(root, 'c', 'active', { ...base('active'), usage: { total_cost: 4.25, per_agent: [
      { cname: 'a', agent: 'same', cost: 1 }, { cname: 'a', agent: 'same', cost: 3 }, { agent: 'b', cost: 2 },
    ] } })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'active')).toMatchObject({ cost: null, liveCost: 4.25 })
  })

  it('deduplicates fallback per-agent entries by identity and keeps greatest cost', async () => {
    writeManifest(root, 'c', 'fallback', { ...base('fallback'), usage: { per_agent: [
      { cname: 'a', agent: 'one', cost: 1 }, { cname: 'a', agent: 'one', cost: 3 },
      { agent: 'two', cost: 2 }, { agent: 'two', cost: 4 },
    ] } })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'fallback')).toMatchObject({ liveCost: 7 })
  })

  it('never exposes live cost for chains or completed teams', async () => {
    writeManifest(root, 'c', 'chain', { ...base('chain', 'chain'), completed: '2026-07-11T11:00:00Z', cost: 2.5 })
    writeManifest(root, 'c', 'done', { ...base('done'), completed: '2026-07-11T11:00:00Z', team_state: 'completed', usage: { total_cost: 9, per_agent: [] } })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'chain')).not.toHaveProperty('liveCost')
    expect(getRun('c', 'done')).not.toHaveProperty('liveCost')
  })
})
