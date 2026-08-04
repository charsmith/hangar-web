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

  it('uses member session cost as canonical cost for a failed team without usage.total_cost', async () => {
    writeManifest(root, 'c', 'failed-session', { ...base('failed-session'), team_state: 'failed', outcome: 'error', usage: { per_agent: [] } }, false)
    writeSession(root, 'failed-session', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(1.25) })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'failed-session')).toMatchObject({ run_id: 'failed-session', status: 'failed', result: 'failure', cost: 1.25 })
    expect(getRun('c', 'failed-session')).not.toHaveProperty('liveCost')
  })

  it('uses member session cost as canonical cost for a killed team without usage.total_cost', async () => {
    writeManifest(root, 'c', 'killed-session', { ...base('killed-session'), team_state: 'killed', outcome: 'error', usage: { per_agent: [] } }, false)
    writeSession(root, 'killed-session', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(2.75) })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'killed-session')).toMatchObject({ run_id: 'killed-session', status: 'killed', result: 'failure', cost: 2.75 })
    expect(getRun('c', 'killed-session')).not.toHaveProperty('liveCost')
  })

  it('preserves an authoritative zero for failed and killed session summaries', async () => {
    writeManifest(root, 'c', 'failed-zero', { ...base('failed-zero'), team_state: 'failed', usage: { total_cost: 8, per_agent: [] } }, false)
    writeSession(root, 'failed-zero', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': '' })
    writeManifest(root, 'c', 'killed-zero', { ...base('killed-zero'), team_state: 'killed', usage: { total_cost: 9, per_agent: [] } }, false)
    writeSession(root, 'killed-zero', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': '' })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'failed-zero')).toMatchObject({ run_id: 'failed-zero', status: 'failed', cost: 0 })
    expect(getRun('c', 'killed-zero')).toMatchObject({ run_id: 'killed-zero', status: 'killed', cost: 0 })
    expect(getRun('c', 'failed-zero')).not.toHaveProperty('liveCost')
    expect(getRun('c', 'killed-zero')).not.toHaveProperty('liveCost')
  })

  it('propagates failed and killed canonical session costs through listRunsPage', async () => {
    writeManifest(root, 'c', 'failed-listed', { ...base('failed-listed'), team_state: 'failed', usage: { per_agent: [] } }, false)
    writeSession(root, 'failed-listed', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(1.5) })
    writeManifest(root, 'c', 'killed-listed', { ...base('killed-listed'), team_state: 'killed', usage: { per_agent: [] } }, false)
    writeSession(root, 'killed-listed', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(2.5) })
    const { listRunsPage } = await import('@/lib/data/runs')
    const items = listRunsPage({ charter: 'c' }).items
    expect(items.find((run) => run.run_id === 'failed-listed')).toMatchObject({ status: 'failed', cost: 1.5 })
    expect(items.find((run) => run.run_id === 'killed-listed')).toMatchObject({ status: 'killed', cost: 2.5 })
    expect(items.find((run) => run.run_id === 'failed-listed')).not.toHaveProperty('liveCost')
    expect(items.find((run) => run.run_id === 'killed-listed')).not.toHaveProperty('liveCost')
  })

  it('keeps starting and running summaries active-shaped while preserving observed zero', async () => {
    writeManifest(root, 'c', 'starting-zero', { ...base('starting-zero'), team_state: 'starting', usage: { total_cost: 8, per_agent: [] } }, false)
    writeSession(root, 'starting-zero', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': '' })
    writeManifest(root, 'c', 'running-zero', { ...base('running-zero'), team_state: 'running', usage: { total_cost: 9, per_agent: [] } }, false)
    writeSession(root, 'running-zero', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': '' })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'starting-zero')).toMatchObject({ run_id: 'starting-zero', status: 'starting', cost: null, liveCost: 0 })
    expect(getRun('c', 'running-zero')).toMatchObject({ run_id: 'running-zero', status: 'running', cost: null, liveCost: 0 })
  })

  it('falls back to failed and killed usage.total_cost when session usage is unavailable or unusable', async () => {
    writeManifest(root, 'c', 'missing-manifest', { ...base('missing-manifest'), team_state: 'failed', usage: { total_cost: 4, per_agent: [] } }, false)
    writeManifest(root, 'c', 'missing-file', { ...base('missing-file'), team_state: 'killed', usage: { total_cost: 5, per_agent: [] } }, false)
    writeSession(root, 'missing-file', [{ cname: 'worker', agent: 'worker', session_file: 'missing.jsonl' }], {})
    writeManifest(root, 'c', 'malformed-only', { ...base('malformed-only'), team_state: 'failed', usage: { total_cost: 6, per_agent: [] } }, false)
    writeSession(root, 'malformed-only', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': ['{not-json', JSON.stringify({ type: 'message', message: { role: 'user' } })].join('\\n') })
    writeManifest(root, 'c', 'unsafe-fallback', { ...base('unsafe-fallback'), team_state: 'killed', usage: { total_cost: 7, per_agent: [] } }, false)
    writeSession(root, 'unsafe-fallback', [
      { cname: 'traversal', agent: 't', session_file: '../outside.jsonl' },
      { cname: 'nul', agent: 'n', session_file: 'x\\0.jsonl' },
      { cname: 'absolute', agent: 'a', session_file: '/tmp/outside.jsonl' },
    ], {})
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'missing-manifest')).toMatchObject({ run_id: 'missing-manifest', status: 'failed', cost: 4 })
    expect(getRun('c', 'missing-file')).toMatchObject({ run_id: 'missing-file', status: 'killed', cost: 5 })
    expect(getRun('c', 'malformed-only')).toMatchObject({ run_id: 'malformed-only', status: 'failed', cost: 6 })
    expect(getRun('c', 'unsafe-fallback')).toMatchObject({ run_id: 'unsafe-fallback', status: 'killed', cost: 7 })
    for (const runId of ['missing-manifest', 'missing-file', 'malformed-only', 'unsafe-fallback'])
      expect(getRun('c', runId)).not.toHaveProperty('liveCost')
  })

  it('preserves zero normalized fallback for a failed or killed team', async () => {
    writeManifest(root, 'c', 'failed-fallback-zero', { ...base('failed-fallback-zero'), team_state: 'failed', usage: { total_cost: 0, per_agent: [] } }, false)
    writeManifest(root, 'c', 'killed-fallback-zero', { ...base('killed-fallback-zero'), team_state: 'killed', usage: { total_cost: 0, per_agent: [] } }, false)
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'failed-fallback-zero')).toMatchObject({ run_id: 'failed-fallback-zero', status: 'failed', cost: 0 })
    expect(getRun('c', 'killed-fallback-zero')).toMatchObject({ run_id: 'killed-fallback-zero', status: 'killed', cost: 0 })
  })

  it('marks stale running and starting manifests failed and uses session cost as canonical cost', async () => {
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
    writeManifest(root, 'c', 'stale-running', { ...base('stale-running'), team_state: 'running', usage: { per_agent: [] } }, false)
    writeSession(root, 'stale-running', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(3.25) })
    writeManifest(root, 'c', 'stale-starting', { ...base('stale-starting'), team_state: 'starting', usage: { per_agent: [] } }, false)
    writeSession(root, 'stale-starting', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(4.25) })
    for (const runId of ['stale-running', 'stale-starting']) {
      const sessionDir = path.join(root, 'c', runId, 'session')
      for (const file of fs.readdirSync(sessionDir)) fs.utimesSync(path.join(sessionDir, file), old, old)
      fs.utimesSync(path.join(root, 'c', runId, 'manifest.json'), old, old)
    }
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'stale-running')).toMatchObject({ run_id: 'stale-running', status: 'failed', result: 'failure', cost: 3.25 })
    expect(getRun('c', 'stale-starting')).toMatchObject({ run_id: 'stale-starting', status: 'failed', result: 'failure', cost: 4.25 })
    expect(getRun('c', 'stale-running')).not.toHaveProperty('liveCost')
    expect(getRun('c', 'stale-starting')).not.toHaveProperty('liveCost')
  })

  it('retains suspended normalized cost and omits liveCost despite session usage', async () => {
    writeManifest(root, 'c', 'suspended-with-session', { ...base('suspended-with-session'), team_state: 'suspended', usage: { total_cost: 8, per_agent: [] } }, false)
    writeSession(root, 'suspended-with-session', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(1) })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'suspended-with-session')).toMatchObject({ run_id: 'suspended-with-session', status: 'suspended', cost: 8 })
    expect(getRun('c', 'suspended-with-session')).not.toHaveProperty('liveCost')
  })

  it('retains chain top-level cost and omits team aggregation', async () => {
    writeManifest(root, 'c', 'chain-top-level', { ...base('chain-top-level', 'chain'), cost: 12.5, completed: '2026-07-11T11:00:00Z', outcome: 'success' }, false)
    writeSession(root, 'chain-top-level', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(99) })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'chain-top-level')).toMatchObject({ run_id: 'chain-top-level', kind: 'chain', cost: 12.5 })
    expect(getRun('c', 'chain-top-level')).not.toHaveProperty('liveCost')
  })

  it('preserves terminal parser security and precedence across malformed, unsafe, duplicate, and empty files', async () => {
    writeManifest(root, 'c', 'terminal-parser', { ...base('terminal-parser'), team_state: 'failed', usage: { total_cost: 50, per_agent: [] } }, false)
    writeSession(root, 'terminal-parser', [
      { cname: 'safe', agent: 'safe', session_file: 'safe.jsonl' },
      { cname: 'duplicate', agent: 'duplicate', session_file: 'safe.jsonl' },
      { cname: 'malformed', agent: 'malformed', session_file: 'malformed.jsonl' },
      { cname: 'traversal', agent: 'traversal', session_file: '../outside.jsonl' },
      { cname: 'nul', agent: 'nul', session_file: 'nul\\0.jsonl' },
      { cname: 'absolute', agent: 'absolute', session_file: '/tmp/outside.jsonl' },
    ], {
      'safe.jsonl': usageLine(2.5),
      'malformed.jsonl': ['{not-json', JSON.stringify({ type: 'message', message: { role: 'user' } })].join('\\n'),
    })
    writeManifest(root, 'c', 'terminal-empty', { ...base('terminal-empty'), team_state: 'killed', usage: { total_cost: 50, per_agent: [] } }, false)
    writeSession(root, 'terminal-empty', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': '' })
    const { getRun } = await import('@/lib/data/runs')
    expect(getRun('c', 'terminal-parser')).toMatchObject({ run_id: 'terminal-parser', status: 'failed', cost: 2.5 })
    expect(getRun('c', 'terminal-empty')).toMatchObject({ run_id: 'terminal-empty', status: 'killed', cost: 0 })
  })
})
