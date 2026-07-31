import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixtureRoot, tempDir, writeManifest } from '../test-fs'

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

function writeSession(rootDir: string, runId: string, members: Array<{ cname: string; agent: string; session_file: string }>, files: Record<string, string>) {
  const dir = path.join(rootDir, 'c', runId, 'session')
  fs.mkdirSync(dir, { recursive: true })
  const runManifestPath = path.join(rootDir, 'c', runId, 'manifest.json')
  const runManifest = fs.existsSync(runManifestPath) ? JSON.parse(fs.readFileSync(runManifestPath, 'utf8')) : {}
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...runManifest, members }))
  for (const [name, contents] of Object.entries(files)) {
    const file = path.join(dir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, contents)
  }
}
function usageLine(total: unknown): string {
  return JSON.stringify({ type: 'message', message: { role: 'assistant', usage: { cost: { total } } } })
}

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

  it('sums every valid nested per-message cost, including decreasing cumulative snapshots', async () => {
    writeManifest(root, 'c', 'nested', { ...base('nested'), usage: { total_cost: 99, per_agent: [{ cname: 'worker', cost: 50 }] } }, false)
    writeSession(root, 'nested', [{ cname: 'worker', agent: 'a', session_file: 'worker.jsonl' }], {
      'worker.jsonl': fs.readFileSync(path.join(fixtureRoot, 'sessions/live-cost-nested.jsonl'), 'utf8'),
    })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'nested')).toMatchObject({ liveCost: 0.45 })
  })

  it('uses a readable empty session as authoritative zero instead of manifest fallback', async () => {
    writeManifest(root, 'c', 'empty', { ...base('empty'), usage: { total_cost: 8, per_agent: [{ cname: 'worker', cost: 4 }] } }, false)
    writeSession(root, 'empty', [{ cname: 'worker', agent: 'a', session_file: 'worker.jsonl' }], { 'worker.jsonl': '' })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'empty')).toMatchObject({ liveCost: 0 })
  })

  it('ignores malformed and non-cost lines, while missing session files trigger fallback usage', async () => {
    writeManifest(root, 'c', 'fallback-branches', { ...base('fallback-branches'), usage: { total_cost: 7, per_agent: [{ cname: 'worker', cost: 2 }, { agent: 'other', cost: 3 }] } }, false)
    writeSession(root, 'fallback-branches', [
      { cname: 'missing', agent: 'm', session_file: 'missing.jsonl' },
      { cname: 'bad', agent: 'b', session_file: 'bad.jsonl' },
    ], { 'bad.jsonl': [usageLine(2), '{not-json', JSON.stringify({ type: 'message', message: { role: 'user', content: 'no usage' } })].join('\n') })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'fallback-branches')).toMatchObject({ liveCost: 2 })
  })

  it('prefers session costs over total_cost and fallback snapshots, deduplicating repeated paths and identities', async () => {
    writeManifest(root, 'c', 'precedence', { ...base('precedence'), usage: { total_cost: 100, per_agent: [
      { cname: 'a', agent: 'same', cost: 1 }, { cname: 'a', agent: 'same', cost: 3 }, { agent: 'b', cost: 5 },
    ] } }, false)
    writeSession(root, 'precedence', [
      { cname: 'a', agent: 'same', session_file: 'shared.jsonl' },
      { cname: 'a-duplicate', agent: 'same', session_file: 'shared.jsonl' },
    ], { 'shared.jsonl': [usageLine(2), usageLine(3)].join('\n') })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'precedence')).toMatchObject({ liveCost: 5 })
  })

  it('ignores zero, negative, nonfinite, and malformed costs while retaining valid values', async () => {
    writeManifest(root, 'c', 'invalid', { ...base('invalid'), usage: { total_cost: Number.NaN, per_agent: [
      { cname: 'zero', cost: 0 }, { cname: 'negative', cost: -2 }, { cname: 'nan', cost: Number.POSITIVE_INFINITY }, { cname: 'valid', cost: 2 },
    ] } })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'invalid')).toMatchObject({ liveCost: 2 })
  })

  it('rejects unsafe session paths and absolute paths outside the configured sessions directory', async () => {
    writeManifest(root, 'c', 'unsafe', { ...base('unsafe'), usage: { total_cost: 6, per_agent: [{ cname: 'worker', cost: 6 }] } }, false)
    writeSession(root, 'unsafe', [
      { cname: 'traversal', agent: 't', session_file: '../outside.jsonl' },
      { cname: 'nul', agent: 'n', session_file: 'x\0.jsonl' },
      { cname: 'absolute', agent: 'a', session_file: '/tmp/outside.jsonl' },
    ], {})
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'unsafe')).toMatchObject({ liveCost: 6 })
  })

  it('includes the compatible liveCost field in list summaries as well as run details', async () => {
    writeManifest(root, 'c', 'listed', { ...base('listed'), usage: { total_cost: 4, per_agent: [] } })
    const { getRun, listRunsPage } = await import('@/lib/data/runs')
    expect(getRun('c', 'listed')).toMatchObject({ liveCost: 4 })
    expect(listRunsPage({ charter: 'c' }).items).toEqual(expect.arrayContaining([expect.objectContaining({ run_id: 'listed', liveCost: 4 })]))
  })

  it('keeps liveCost absent for mixed-status completed teams and chains while active teams expose it', async () => {
    writeManifest(root, 'c', 'chain', { ...base('chain', 'chain'), completed: '2026-07-11T11:00:00Z', cost: 2.5 })
    writeManifest(root, 'c', 'done', { ...base('done'), completed: '2026-07-11T11:00:00Z', team_state: 'completed', usage: { total_cost: 9, per_agent: [] } })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'chain')).not.toHaveProperty('liveCost')
    expect(getRun('c', 'done')).not.toHaveProperty('liveCost')
  })
})
