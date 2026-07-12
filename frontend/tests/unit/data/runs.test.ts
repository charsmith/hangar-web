import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installRunFixtures, tempDir, writeManifest } from '../test-fs'

vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string

beforeEach(() => {
  vi.resetModules()
  root = tempDir()
  installRunFixtures(root)
  process.env.AGENT_TEAMS_DIR = root
})

afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function data() {
  return import('@/lib/data/runs') as Promise<Record<string, (...args: unknown[]) => unknown>>
}

function entries(result: unknown): Record<string, unknown>[] {
  const value = result as Record<string, unknown>
  return (value.items ?? value.runs) as Record<string, unknown>[]
}

describe('run filesystem compatibility and domain semantics', () => {
  it('reads current session and legacy root manifests and prefers a session manifest', async () => {
    writeManifest(root, 'fixture-charter', 'legacy-team', { broken: true }, true)
    const { listRuns } = await data()
    const runs = entries(listRuns({ page_size: 100 }))
    expect(runs.map((run) => run.run_id)).toEqual(
      expect.arrayContaining(['current-success', 'legacy-chain'])
    )
    expect(runs.find((run) => run.run_id === 'legacy-team')?.outcome).toBe('success')
  })

  it('skips malformed and structurally invalid manifests without losing valid siblings', async () => {
    const dir = path.join(root, 'fixture-charter', 'invalid', 'session')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'manifest.json'), '{')
    writeManifest(root, 'fixture-charter', 'invalid-kind', {
      charter: 'fixture-charter',
      kind: 'bogus',
      run_id: 'x',
      task: 'x',
      started: new Date().toISOString(),
    })
    writeManifest(root, 'fixture-charter', 'invalid-steps', {
      charter: 'fixture-charter',
      kind: 'chain',
      run_id: 'x',
      task: 'x',
      started: new Date().toISOString(),
      steps: 'nope',
    })
    const { listRuns } = await data()
    const runs = entries(listRuns({ page_size: 100 }))
    expect(runs.some((run) => run.run_id === 'current-success')).toBe(true)
    expect(runs.some((run) => String(run.run_id).startsWith('invalid'))).toBe(false)
  })

  it.each(['starting', 'running', 'suspended', 'completed', 'failed', 'killed'])(
    'preserves explicit %s lifecycle regardless of file age',
    async (state) => {
      writeManifest(root, 'states', state, {
        charter: 'states',
        kind: 'team',
        run_id: state,
        task: state,
        workDir: '/tmp',
        started: '2020-01-01T00:00:00Z',
        completed: null,
        outcome: null,
        team_state: state,
        members: [],
      })
      const { getRun } = await data()
      expect((getRun('states', state) as Record<string, unknown>).status).toBe(state)
    }
  )

  it('treats unknown team_state as absent and falls back to outcome', async () => {
    writeManifest(root, 'states', 'unknown', {
      charter: 'states',
      kind: 'team',
      run_id: 'unknown',
      task: 'x',
      workDir: '/tmp',
      started: '2020-01-01T00:00:00Z',
      outcome: 'success',
      team_state: 'future-state',
      members: [],
    })
    const { getRun } = await data()
    const run = getRun('states', 'unknown') as Record<string, unknown>
    expect(run.status).toBe('completed')
    expect(run.team_state).toBeUndefined()
  })

  it('accepts delivery_failed manifests and treats them as failed results', async () => {
    writeManifest(root, 'states', 'delivery-failed', {
      charter: 'states',
      kind: 'team',
      run_id: 'delivery-failed',
      task: 'delivery failed',
      workDir: '/tmp',
      started: '2026-07-11T10:00:00Z',
      completed: '2026-07-11T10:05:00Z',
      outcome: 'delivery_failed',
      team_state: 'completed',
      members: [],
      worktrees: [
        {
          kind: 'shared',
          branch_disposition: 'uncommitted',
          retained_branch: 'charter/recovery',
          teardown_error: { stage: 'status', message: 'dirty worktree' },
        },
      ],
    })
    const { getRun } = await data()
    expect(getRun('states', 'delivery-failed')).toMatchObject({
      status: 'completed',
      result: 'failure',
      outcome: 'delivery_failed',
      worktrees: [
        {
          branch_disposition: 'uncommitted',
          retained_branch: 'charter/recovery',
        },
      ],
    })
  })

  it('separates completed lifecycle from rejected and unknown results', async () => {
    const { getRun } = await data()
    expect(getRun('fixture-charter', 'current-rejected')).toMatchObject({
      status: 'completed',
      result: 'rejected',
      outcome: 'rejected',
    })
    expect(getRun('fixture-charter', 'current-completed-null')).toMatchObject({
      status: 'completed',
      result: 'unknown',
      outcome: null,
    })
    expect(getRun('fixture-charter', 'current-success')).toMatchObject({
      status: 'completed',
      result: 'success',
    })
  })

  it('counts rejected and completed-without-outcome in the denominator but not numerator', async () => {
    const { getStats } = await data()
    const stats = getStats() as Record<string, unknown>
    expect(stats.successRate).toBeCloseTo((4 / 7) * 100) // successes: current, legacy team, two chains; eligible: + rejected + completed-null + killed
    expect(stats.activeRuns).toBe(1)
  })

  it('excludes suspended and active lifecycles from success eligibility', async () => {
    writeManifest(root, 'states', 'running', {
      charter: 'states',
      kind: 'team',
      run_id: 'running',
      task: 'x',
      workDir: '/tmp',
      started: new Date().toISOString(),
      outcome: null,
      team_state: 'running',
      members: [],
    })
    const { getStats } = await data()
    const stats = getStats() as Record<string, unknown>
    expect(stats.activeRuns).toBe(2)
    expect(stats.successRate).toBeCloseTo((4 / 7) * 100)
  })

  it('does not cap global statistics or charter aggregations at 100 runs', async () => {
    for (let index = 0; index < 105; index++) {
      writeManifest(root, 'large', String(index).padStart(3, '0'), {
        charter: 'large',
        kind: 'team',
        run_id: String(index),
        task: 'bulk',
        workDir: '/tmp',
        started: new Date(Date.UTC(2026, 6, 11, 0, index)).toISOString(),
        completed: new Date(Date.UTC(2026, 6, 11, 0, index + 1)).toISOString(),
        outcome: index === 104 ? 'error' : 'success',
        team_state: index === 104 ? 'failed' : 'completed',
        members: [],
      })
    }
    const { getStats, getCharterRunCount, getCharterLastRun } = await data()
    expect((getStats() as Record<string, unknown>).totalRuns).toBe(114)
    expect(getCharterRunCount('large')).toBe(105)
    expect(getCharterLastRun('large')).toBe(new Date(Date.UTC(2026, 6, 11, 0, 104)).toISOString())
  })

  it('supports filtering every normalized lifecycle status', async () => {
    const { listRuns } = await data()
    for (const status of ['completed', 'killed', 'suspended']) {
      const result = listRuns({ status, page: 1, page_size: 100 })
      expect(entries(result).every((run) => run.status === status)).toBe(true)
      expect(entries(result).length).toBeGreaterThan(0)
    }
  })

  it('preserves nullable in-progress chain fields and inline steps', async () => {
    const { getRun } = await data()
    expect(getRun('fixture-charter', 'in-progress-chain')).toMatchObject({
      kind: 'chain',
      completed: null,
      outcome: null,
      cost: null,
      steps: expect.arrayContaining([
        expect.objectContaining({ step: 1, agent: null, model: null, status: 'pending' }),
        expect.objectContaining({ step: 2, agent: 'writer', model: null, status: 'waiting' }),
      ]),
    })
  })

  it('uses top-level current and legacy chain cost but leaves unknown team cost null', async () => {
    const { getRun } = await data()
    expect((getRun('fixture-charter', 'completed-chain') as Record<string, unknown>).cost).toBe(2.5)
    expect((getRun('fixture-charter', 'legacy-chain') as Record<string, unknown>).cost).toBe(3)
    expect(
      (getRun('fixture-charter', 'current-completed-null') as Record<string, unknown>).cost
    ).toBeNull()
  })

  it('uses launch target only after worktree target/shared/any fallbacks', async () => {
    const { getRun } = await data()
    expect(
      (getRun('fixture-charter', 'current-success') as Record<string, unknown>).targetDir
    ).toBe('launch-target')
    writeManifest(root, 'fixture-charter', 'launch-null', {
      charter: 'fixture-charter',
      kind: 'team',
      run_id: 'launch-null',
      task: 'x',
      workDir: '/must-not-guess',
      started: new Date().toISOString(),
      members: [],
    })
    const session = path.join(root, 'fixture-charter', 'launch-null', 'session')
    fs.writeFileSync(path.join(session, 'launch.json'), JSON.stringify({ target_dir: null }))
    expect(
      (getRun('fixture-charter', 'launch-null') as Record<string, unknown>).targetDir
    ).toBeUndefined()
  })

  it('tolerates malformed launch JSON', async () => {
    const launch = path.join(root, 'fixture-charter', 'current-success', 'session', 'launch.json')
    fs.writeFileSync(launch, '{')
    const { getRun } = await data()
    expect(() => getRun('fixture-charter', 'current-success')).not.toThrow()
  })

  it('retains valid communications before and after malformed and trailing partial lines', async () => {
    const { getRunSession } = await data()
    const session = getRunSession('fixture-charter', 'current-success') as Record<string, unknown>
    expect(session.coms).toHaveLength(2)
  })

  it('returns an empty live session when the session directory exists before coms.jsonl', async () => {
    const { getRunSession } = await data()
    expect(getRunSession('fixture-charter', 'in-progress-chain')).toMatchObject({
      coms: [],
      hasBlackboard: false,
      hasInfo: false,
    })
  })

  it('reads current and legacy blackboard and info markdown', async () => {
    const { getRunSessionMd } = await data()
    expect(getRunSessionMd('fixture-charter', 'current-success', 'blackboard')).toContain(
      'Blackboard'
    )
    expect(getRunSessionMd('fixture-charter', 'current-success', 'info')).toContain('Session info')
    const legacy = path.join(root, 'fixture-charter', 'legacy-team')
    fs.writeFileSync(path.join(legacy, 'blackboard.md'), 'legacy board')
    expect(getRunSessionMd('fixture-charter', 'legacy-team', 'blackboard')).toBe('legacy board')
  })
})
