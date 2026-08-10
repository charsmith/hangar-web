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
    const stats = getStats(30) as Record<string, unknown>
    expect(stats.successRate).toBeCloseTo((4 / 7) * 100) // Explicit 30D keeps the fixture runs in the approved UTC window.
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
    const stats = getStats(30) as Record<string, unknown>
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
        started: new Date(Date.now() - 86_400_000 + index * 1_000).toISOString(),
        completed: new Date(Date.UTC(2026, 6, 11, 0, index + 1)).toISOString(),
        outcome: index === 104 ? 'error' : 'success',
        team_state: index === 104 ? 'failed' : 'completed',
        members: [],
      })
    }
    const { getStats, getCharterRunCount, getCharterLastRun } = await data()
    // Explicit 30D includes the repository fixtures as well as the 105-row stress set.
    expect((getStats(30) as Record<string, unknown>).totalRuns).toBe(114)
    expect(getCharterRunCount('large')).toBe(105)
    const run104Manifest = path.join(root, 'large', '104', 'session', 'manifest.json')
    const laterTime = new Date(Date.now() + 86_400_000)  // 24h from now — always in the future
    fs.utimesSync(run104Manifest, laterTime, laterTime)
    expect(getCharterLastRun('large')).toBe(laterTime.toISOString())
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

  // ─── listRunsPage taskProgress enrichment ───────────────────────────────────────

describe('listRunsPage taskProgress enrichment', () => {
  function writeLedger(runDir: string, content: unknown): void {
    const sessionDir = path.join(runDir, 'session')
    fs.mkdirSync(sessionDir, { recursive: true })
    fs.writeFileSync(
      path.join(sessionDir, 'task-ledger.json'),
      typeof content === 'string' ? content : JSON.stringify(content)
    )
  }

  function makeRunDir(charter: string, runId: string): string {
    return path.join(root, charter, runId)
  }

  it('taskProgress is included in listRunsPage items when task-ledger.json exists with valid subtasks', async () => {
    writeManifest(root, 'charter-a', 'run-ledger-1', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-ledger-1',
      task: 'task with ledger',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-a', 'run-ledger-1'), {
      schema_version: 1,
      task: 'task with ledger',
      subtasks: [
        { id: '1', step: 'plan', assignee: 'planner', status: 'done' },
        { id: '2', step: 'implement', assignee: 'coder', status: 'pending' },
      ],
    })
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-ledger-1')
    expect(item).toBeDefined()
    expect(item?.taskProgress).toEqual(expect.objectContaining({
      done: 1,
      total: 2,
      subtasks: [
        expect.objectContaining({ id: '1', status: 'done' }),
        expect.objectContaining({ id: '2', status: 'pending' }),
      ],
    }))
  })

  it('taskProgress clones subtasks for list consumers without exposing mutable ledger state', async () => {
    writeManifest(root, 'charter-a', 'run-cloned-ledger', {
      charter: 'charter-a', kind: 'team', run_id: 'run-cloned-ledger', task: 'clone', workDir: '/tmp', started: new Date().toISOString(), team_state: 'running', members: [],
    })
    writeLedger(makeRunDir('charter-a', 'run-cloned-ledger'), {
      schema_version: 1, task: 'clone', subtasks: [{ id: 'one', step: 'plan', assignee: 'planner', status: 'pending' }],
    })
    const { listRunsPage, getRunTaskLedger } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((run) => run.run_id === 'run-cloned-ledger')
    const subtasks = (item?.taskProgress as { subtasks?: unknown[] })?.subtasks
    expect(subtasks).toEqual([expect.objectContaining({ id: 'one', status: 'pending' })])
    expect(subtasks).not.toBe((getRunTaskLedger('charter-a', 'run-cloned-ledger') as { subtasks: unknown[] }).subtasks)
  })

  it('taskProgress is omitted from listRunsPage items when no task-ledger.json file exists', async () => {
    writeManifest(root, 'charter-a', 'run-no-ledger', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-no-ledger',
      task: 'no ledger task',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-no-ledger')
    expect(item).toBeDefined()
    expect(item?.taskProgress).toBeUndefined()
  })

  it('taskProgress is omitted when task-ledger.json contains invalid JSON', async () => {
    writeManifest(root, 'charter-b', 'run-bad-json', {
      charter: 'charter-b',
      kind: 'team',
      run_id: 'run-bad-json',
      task: 'bad json ledger',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-b', 'run-bad-json'), '{not valid json')
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-bad-json')
    expect(item).toBeDefined()
    expect(item?.taskProgress).toBeUndefined()
  })

  it('taskProgress.done counts logical done chains (failed+done retry = 1 done, not 2)', async () => {
    writeManifest(root, 'charter-c', 'run-retry', {
      charter: 'charter-c',
      kind: 'team',
      run_id: 'run-retry',
      task: 'retry task',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-c', 'run-retry'), {
      schema_version: 1,
      task: 'retry task',
      subtasks: [
        { id: 'st-1', step: 'plan', assignee: 'planner', status: 'failed' },
        { id: 'st-1-r1', step: 'plan', assignee: 'planner', status: 'done', retry_of: 'st-1' },
      ],
    })
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-retry')
    // failed+done retry = 1 logical chain, done = 1
    expect(item?.taskProgress).toEqual(expect.objectContaining({ done: 1, total: 1, subtasks: expect.any(Array) }))
  })

  it('taskProgress.total equals number of logical chains (not raw subtask count)', async () => {
    writeManifest(root, 'charter-c', 'run-chains', {
      charter: 'charter-c',
      kind: 'team',
      run_id: 'run-chains',
      task: 'chain count task',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-c', 'run-chains'), {
      schema_version: 1,
      task: 'chain count task',
      subtasks: [
        // chain 1: 3 raw subtasks but 1 logical chain
        { id: 'a1', step: 'plan', assignee: 'p', status: 'failed' },
        { id: 'a2', step: 'plan', assignee: 'p', status: 'failed', retry_of: 'a1' },
        { id: 'a3', step: 'plan', assignee: 'p', status: 'done', retry_of: 'a2' },
        // chain 2: standalone pending
        { id: 'b1', step: 'impl', assignee: 'c', status: 'pending' },
      ],
    })
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-chains')
    // 4 raw subtasks, but only 2 logical chains
    expect(item?.taskProgress).toEqual(expect.objectContaining({ done: 1, total: 2, subtasks: expect.any(Array) }))
  })

  it('taskProgress is omitted when task-ledger.json has unknown schema_version', async () => {
    writeManifest(root, 'charter-d', 'run-schema', {
      charter: 'charter-d',
      kind: 'team',
      run_id: 'run-schema',
      task: 'schema version task',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-d', 'run-schema'), {
      schema_version: 99,
      task: 'schema version task',
      subtasks: [
        { id: '1', step: 'plan', assignee: 'planner', status: 'done' },
      ],
    })
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-schema')
    expect(item).toBeDefined()
    expect(item?.taskProgress).toBeUndefined()
  })

  it('taskProgress is omitted when subtasks array is empty', async () => {
    writeManifest(root, 'charter-d', 'run-empty-subs', {
      charter: 'charter-d',
      kind: 'team',
      run_id: 'run-empty-subs',
      task: 'empty subtasks',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-d', 'run-empty-subs'), {
      schema_version: 1,
      task: 'empty subtasks',
      subtasks: [],
    })
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 100 }) as { items: Record<string, unknown>[] }
    const item = result.items.find((r) => r.run_id === 'run-empty-subs')
    expect(item).toBeDefined()
    expect(item?.taskProgress).toBeUndefined()
  })

  it('getRun() does NOT include taskProgress (enrichment is listRunsPage-only)', async () => {
    writeManifest(root, 'charter-e', 'run-getrun', {
      charter: 'charter-e',
      kind: 'team',
      run_id: 'run-getrun',
      task: 'getrun task',
      workDir: '/tmp',
      started: new Date().toISOString(),
      team_state: 'running',
      members: [],
    })
    writeLedger(makeRunDir('charter-e', 'run-getrun'), {
      schema_version: 1,
      task: 'getrun task',
      subtasks: [
        { id: '1', step: 'plan', assignee: 'planner', status: 'done' },
      ],
    })
    const { getRun } = await data()
    const run = getRun('charter-e', 'run-getrun') as Record<string, unknown>
    expect(run).not.toBeNull()
    expect(run.taskProgress).toBeUndefined()
  })

  it('getStats() result for a run with a task-ledger does not throw or add taskProgress', async () => {
    writeManifest(root, 'charter-e', 'run-stats', {
      charter: 'charter-e',
      kind: 'team',
      run_id: 'run-stats',
      task: 'stats task',
      workDir: '/tmp',
      started: new Date().toISOString(),
      completed: new Date().toISOString(),
      outcome: 'success',
      team_state: 'completed',
      members: [],
    })
    writeLedger(makeRunDir('charter-e', 'run-stats'), {
      schema_version: 1,
      task: 'stats task',
      subtasks: [
        { id: '1', step: 'plan', assignee: 'planner', status: 'done' },
      ],
    })
    const { getStats } = await data()
    expect(() => getStats()).not.toThrow()
    const stats = getStats() as Record<string, unknown>
    expect(stats.taskProgress).toBeUndefined()
  })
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

  // ─── resumed_at forwarding (D1–D3) ────────────────────────────────────────

  // D1: getRun forwards resumed_at from team manifest
  it('getRun forwards resumed_at from team manifest', async () => {
    writeManifest(root, 'states', 'resumed', {
      charter: 'states',
      kind: 'team',
      run_id: 'resumed',
      task: 'resumed run',
      workDir: '/tmp',
      started: '2026-07-11T10:00:00Z',
      completed: '2026-07-11T10:10:00Z',
      outcome: 'success',
      team_state: 'completed',
      members: [],
      resumed_at: '2026-07-12T10:05:00.000Z',
    })
    const { getRun } = await data()
    const run = getRun('states', 'resumed') as Record<string, unknown>
    expect(run).not.toBeNull()
    expect(run.resumed_at).toBe('2026-07-12T10:05:00.000Z')
  })

  // D2: getRun result has no resumed_at when field absent
  it('getRun result has no resumed_at when field absent', async () => {
    writeManifest(root, 'states', 'no-resumed', {
      charter: 'states',
      kind: 'team',
      run_id: 'no-resumed',
      task: 'normal run',
      workDir: '/tmp',
      started: '2026-07-11T10:00:00Z',
      completed: '2026-07-11T10:10:00Z',
      outcome: 'success',
      team_state: 'completed',
      members: [],
    })
    const { getRun } = await data()
    const run = getRun('states', 'no-resumed') as Record<string, unknown>
    expect(run).not.toBeNull()
    expect(run.resumed_at).toBeUndefined()
  })

  // D3: getRun strips non-string resumed_at
  it('getRun strips non-string resumed_at', async () => {
    writeManifest(root, 'states', 'bad-resumed', {
      charter: 'states',
      kind: 'team',
      run_id: 'bad-resumed',
      task: 'bad resumed_at',
      workDir: '/tmp',
      started: '2026-07-11T10:00:00Z',
      completed: '2026-07-11T10:10:00Z',
      outcome: 'success',
      team_state: 'completed',
      members: [],
      resumed_at: 42,
    })
    const { getRun } = await data()
    const run = getRun('states', 'bad-resumed') as Record<string, unknown>
    expect(run).not.toBeNull()
    // Non-string resumed_at must be stripped — returned as undefined
    expect(run.resumed_at).toBeUndefined()
  })

  // ─── lastActivityAt tests (Task B) ────────────────────────────────────────

  describe('lastActivityAt derivation and sort order', () => {
    it('lastActivityAt is set from the session manifest.json mtime', async () => {
      writeManifest(root, 'states', 'mtime-run', {
        charter: 'states',
        kind: 'team',
        run_id: 'mtime-run',
        task: 'x',
        started: '2026-07-10T00:00:00Z',
        team_state: 'completed',
        members: [],
      })
      const manifestPath = path.join(root, 'states', 'mtime-run', 'session', 'manifest.json')
      const specificTime = new Date('2025-01-01T12:00:00.000Z')
      fs.utimesSync(manifestPath, specificTime, specificTime)
      const { getRun } = await data()
      const run = getRun('states', 'mtime-run') as Record<string, unknown>
      expect(run.lastActivityAt).toBe('2025-01-01T12:00:00.000Z')
    })

    it('lastActivityAt reflects coms.jsonl mtime when it is newer than manifest.json', async () => {
      writeManifest(root, 'states', 'coms-run', {
        charter: 'states',
        kind: 'team',
        run_id: 'coms-run',
        task: 'x',
        started: '2026-07-10T00:00:00Z',
        team_state: 'running',
        members: [],
      })
      const sessionDir = path.join(root, 'states', 'coms-run', 'session')
      const comsPath = path.join(sessionDir, 'coms.jsonl')
      fs.writeFileSync(comsPath, '')
      const comsTime = new Date('2027-06-15T08:00:00.000Z')
      fs.utimesSync(comsPath, comsTime, comsTime)
      const { getRun } = await data()
      const run = getRun('states', 'coms-run') as Record<string, unknown>
      expect(run.lastActivityAt).toBe('2027-06-15T08:00:00.000Z')
    })

    it('collectAllRuns sorts by lastActivityAt descending, not by started', async () => {
      writeManifest(root, 'states', 'sort-run-a', {
        charter: 'states',
        kind: 'team',
        run_id: 'sort-run-a',
        task: 'x',
        started: '2026-07-15T00:00:00Z',
        team_state: 'completed',
        members: [],
      })
      const manifestA = path.join(root, 'states', 'sort-run-a', 'session', 'manifest.json')
      fs.utimesSync(manifestA, new Date('2026-07-01T00:00:00Z'), new Date('2026-07-01T00:00:00Z'))

      writeManifest(root, 'states', 'sort-run-b', {
        charter: 'states',
        kind: 'team',
        run_id: 'sort-run-b',
        task: 'x',
        started: '2026-07-01T00:00:00Z',
        team_state: 'completed',
        members: [],
      })
      const manifestB = path.join(root, 'states', 'sort-run-b', 'session', 'manifest.json')
      fs.utimesSync(manifestB, new Date('2026-07-15T00:00:00Z'), new Date('2026-07-15T00:00:00Z'))

      const { listRuns } = await data()
      const runs = entries(listRuns({ page_size: 200 }))
      const idxA = runs.findIndex((r) => r.run_id === 'sort-run-a')
      const idxB = runs.findIndex((r) => r.run_id === 'sort-run-b')
      expect(idxB).toBeLessThan(idxA)
    })

    it('collectAllRuns sort falls back to started order when mtimes equal started', async () => {
      const starts = [
        '2026-07-01T00:00:00Z',
        '2026-07-02T00:00:00Z',
        '2026-07-03T00:00:00Z',
      ] as const
      for (const started of starts) {
        const runId = `stable-${started.slice(0, 10)}`
        writeManifest(root, 'stable-charter', runId, {
          charter: 'stable-charter',
          kind: 'team',
          run_id: runId,
          task: 'x',
          started,
          team_state: 'completed',
          members: [],
        })
        const mpath = path.join(root, 'stable-charter', runId, 'session', 'manifest.json')
        const t = new Date(started)
        fs.utimesSync(mpath, t, t)
      }
      const { listRuns } = await data()
      const runs = entries(listRuns({ page_size: 200 }))
      const filtered = runs
        .filter((r) => String(r.run_id).startsWith('stable-'))
        .map((r) => r.run_id as string)
      expect(filtered).toEqual([
        'stable-2026-07-03',
        'stable-2026-07-02',
        'stable-2026-07-01',
      ])
    })

    it('getCharterLastRun returns lastActivityAt of most recently active run, not its started', async () => {
      writeManifest(root, 'activity-charter', 'run-old', {
        charter: 'activity-charter',
        kind: 'team',
        run_id: 'run-old',
        task: 'x',
        started: '2026-07-15T00:00:00Z',
        team_state: 'completed',
        members: [],
      })
      const manifestOld = path.join(root, 'activity-charter', 'run-old', 'session', 'manifest.json')
      fs.utimesSync(manifestOld, new Date('2026-07-01T00:00:00Z'), new Date('2026-07-01T00:00:00Z'))

      writeManifest(root, 'activity-charter', 'run-new', {
        charter: 'activity-charter',
        kind: 'team',
        run_id: 'run-new',
        task: 'x',
        started: '2026-07-01T00:00:00Z',
        team_state: 'completed',
        members: [],
      })
      const manifestNew = path.join(root, 'activity-charter', 'run-new', 'session', 'manifest.json')
      fs.utimesSync(manifestNew, new Date('2026-07-20T00:00:00Z'), new Date('2026-07-20T00:00:00Z'))

      const { getCharterLastRun } = await data()
      expect(getCharterLastRun('activity-charter')).toBe('2026-07-20T00:00:00.000Z')
    })

    it('lastActivityAt falls back to manifest.started when no session files exist (latestActivity returns 0)', async () => {
      writeManifest(root, 'states', 'empty-session-run', {
        charter: 'states',
        kind: 'team',
        run_id: 'empty-session-run',
        task: 'x',
        started: '2026-07-10T12:00:00.000Z',
        team_state: 'running',
        members: [],
      }, false) // root-level manifest.json, NOT in session/
      // Create empty session dir — no files inside, so latestActivity() returns 0
      fs.mkdirSync(path.join(root, 'states', 'empty-session-run', 'session'), { recursive: true })

      const { getRun } = await data()
      const run = getRun('states', 'empty-session-run') as Record<string, unknown>
      expect(run).not.toBeNull()
      // Must NOT be the epoch date "1970-01-01T00:00:00.000Z"
      expect(run.lastActivityAt).not.toBe('1970-01-01T00:00:00.000Z')
      // Must fall back to manifest.started
      expect(run.lastActivityAt).toBe('2026-07-10T12:00:00.000Z')
    })
  })

  it('uses duration only when both timestamps are valid and completion is nonnegative', async () => {
    const cases = [
      { id: 'valid', started: '2026-07-11T00:00:00Z', completed: '2026-07-11T00:00:01Z', expected: 1000 },
      { id: 'offset', started: '2026-07-11T02:00:00+02:00', completed: '2026-07-11T00:00:01Z', expected: 1000 },
      { id: 'bad-start', started: 'invalid', completed: '2026-07-11T00:00:01Z' },
      { id: 'bad-completion', started: '2026-07-11T00:00:00Z', completed: 'invalid' },
      { id: 'negative', started: '2026-07-11T00:00:02Z', completed: '2026-07-11T00:00:01Z' },
      { id: 'missing', started: '2026-07-11T00:00:00Z', completed: null },
    ]
    for (const item of cases) {
      writeManifest(root, 'timing', item.id, {
        charter: 'timing', kind: 'chain', run_id: item.id, task: item.id,
        started: item.started, completed: item.completed, outcome: 'success', steps: [], cost: null,
      })
    }
    const { listRuns } = await data()
    const runs = entries(listRuns({ charter: 'timing', page_size: 100 }))
    for (const item of cases) expect(runs.find((run) => run.run_id === item.id)?.durationMs).toBe(item.expected)
    expect(runs.find((run) => run.run_id === 'valid')?.completed).toBe('2026-07-11T00:00:01Z')
  })

  it('accepts merge_failed outcome and resolves to partial status and result', async () => {
    writeManifest(root, 'states', 'merge-failed', {
      charter: 'states',
      kind: 'chain',
      run_id: 'merge-failed',
      task: 'merge failed run',
      started: '2026-07-14T10:00:00Z',
      completed: '2026-07-14T10:05:00Z',
      outcome: 'merge_failed',
      steps: [],
      cost: null,
    })
    const { getRun } = await data()
    const run = getRun('states', 'merge-failed')
    // Test 7: parseManifest accepts merge_failed (not silently dropped)
    expect(run).not.toBeNull()
    expect((run as Record<string, unknown>)?.outcome).toBe('merge_failed')
    // Test 8: resolveDisplayStatus → 'partial'
    expect((run as Record<string, unknown>)?.status).toBe('partial')
    // Test 9: resolveRunResult → 'partial'
    expect((run as Record<string, unknown>)?.result).toBe('partial')
  })
})

// Selected dashboard projections intentionally use a typed UTC interval while Active Now
// remains a full-snapshot status count. These cases are expected to fail before implementation.
describe('All Time dashboard run window', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'))
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(root, { recursive: true })
  })

  afterEach(() => vi.useRealTimers())

  function allTimeRun(runId: string, started: string, overrides: Record<string, unknown> = {}) {
    writeManifest(root, 'all-time', runId, {
      charter: 'all-time', kind: 'team', run_id: runId, task: runId,
      started, completed: started, outcome: 'success', team_state: 'completed', members: [],
      usage: { total_cost: 2, per_agent: [] }, ...overrides,
    })
  }

  it('includes recent and historical runs in All Time totals, charter rows, success rate, cost, and daily data', async () => {
    allTimeRun('old', '2026-01-01T00:00:00.000Z', { usage: { total_cost: 7, per_agent: [] } })
    allTimeRun('recent', '2026-07-19T00:00:00.000Z', { usage: { total_cost: 5, per_agent: [] } })
    const { getStats } = await data()
    const stats = getStats('all' as never) as Record<string, unknown>
    expect(stats.totalRuns).toBe(2)
    expect(stats.totalCost).toBe(12)
    expect(stats.successRate).toBe(100)
    expect(stats.runsByCharter).toEqual([expect.objectContaining({ charter: 'all-time', count: 2 })])
    expect(stats.runsByDay).toEqual(expect.arrayContaining([
      expect.objectContaining({ date: '2026-01-01', total: 1 }),
      expect.objectContaining({ date: '2026-07-19', total: 1 }),
    ]))
  })

  it('starts All Time rows at the oldest valid UTC day, fills gaps, and ends on today', async () => {
    allTimeRun('old', '2026-07-17T23:30:00-04:00')
    allTimeRun('new', '2026-07-20T11:00:00.000Z')
    const { getStats } = await data()
    const stats = getStats('all' as never) as Record<string, unknown>
    const days = stats.runsByDay as Array<Record<string, unknown>>
    expect(days.map((day) => day.date)).toEqual(['2026-07-18', '2026-07-19', '2026-07-20'])
    expect(days[1]).toMatchObject({ total: 0 })
  })

  it('excludes malformed, timezone-less, invalid, future, and exact-captured-now starts from All Time', async () => {
    allTimeRun('valid', '2026-07-19T00:00:00.000Z', { usage: { total_cost: 3, per_agent: [] } })
    for (const [id, started] of [
      ['space', '2026-07-19 00:00:00Z'],
      ['timezone-less', '2026-07-19T00:00:00'],
      ['invalid', '2026-02-30T00:00:00.000Z'],
      ['future', '2026-07-21T00:00:00.000Z'],
      ['exact-now', '2026-07-20T12:00:00.000Z'],
    ]) allTimeRun(id, started, { usage: { total_cost: 99, per_agent: [] } })
    const { getStats } = await data()
    const stats = getStats('all' as never) as Record<string, unknown>
    expect(stats.totalRuns).toBe(1)
    expect(stats.totalCost).toBe(3)
    expect((stats.runsByCharter as Array<Record<string, unknown>>)[0].count).toBe(1)
  })

  it('returns zero KPIs and empty daily arrays when All Time has no valid starts', async () => {
    allTimeRun('invalid', '2026-02-30T00:00:00.000Z')
    allTimeRun('future', '2026-07-21T00:00:00.000Z')
    const { getStats } = await data()
    const stats = getStats('all' as never) as Record<string, unknown>
    expect(stats).toMatchObject({ totalRuns: 0, totalCost: 0, successRate: 0, runsByCharter: [], runsByDay: [], costByDay: [] })
  })

  it('keeps an ancient All Time run in aggregates, caps daily rows, and folds it into the first row', async () => {
    allTimeRun('ancient', '1900-01-01T00:00:00.000Z', { usage: { total_cost: 11, per_agent: [] } })
    const { getStats } = await data()
    const stats = getStats('all' as never) as Record<string, unknown>
    const days = stats.runsByDay as Array<Record<string, unknown>>
    expect(stats.totalRuns).toBe(1)
    expect(stats.totalCost).toBe(11)
    expect(days).toHaveLength(3660)
    expect(days[0].total).toBe(1)
  })

  it('keeps an old active run in global Active Now even when its history is ancient', async () => {
    allTimeRun('old-running', '2020-01-01T00:00:00.000Z', { completed: null, outcome: null, team_state: 'running' })
    const { getStats } = await data()
    expect((getStats('all' as never) as Record<string, unknown>).activeRuns).toBe(1)
  })
})

describe('selected dashboard run windows', () => {
  function runManifest(runId: string, started: string, overrides: Record<string, unknown> = {}) {
    writeManifest(root, 'windowed', runId, {
      charter: 'windowed', kind: 'team', run_id: runId, task: runId,
      started, completed: started, outcome: 'success', team_state: 'completed', members: [],
      usage: { total_cost: 2, per_agent: [] }, ...overrides,
    })
  }

  it('defaults to fourteen historical buckets and excludes older runs from historical totals', async () => {
    const now = Date.now()
    runManifest('recent', new Date(now - 2 * 86400000).toISOString())
    runManifest('old', new Date(now - 20 * 86400000).toISOString())
    const { getStats } = await data()
    const stats = getStats() as Record<string, unknown>
    expect((stats.runsByDay as unknown[]).length).toBe(14)
    const charter = (stats.runsByCharter as Array<Record<string, unknown>>).find((row) => row.charter === 'windowed')
    expect(charter?.count).toBe(1)
  })

  it.each([7, 14, 30] as const)('returns exactly %s UTC buckets and filters historical charter rows', async (days) => {
    const now = Date.now()
    runManifest('inside', new Date(now - Math.min(days - 1, 2) * 86400000).toISOString())
    runManifest('outside', new Date(now - (days + 2) * 86400000).toISOString())
    const { getStats } = await data()
    const stats = getStats(days) as Record<string, unknown>
    expect((stats.runsByDay as unknown[]).length).toBe(days)
    const charter = (stats.runsByCharter as Array<Record<string, unknown>>).find((row) => row.charter === 'windowed')
    expect(charter?.count).toBe(1)
  })

  it('includes exact oldest UTC-midnight boundary but excludes now, future, invalid, and non-finite timestamps', async () => {
    const now = new Date()
    const utcToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    const start = new Date(utcToday - 6 * 86400000)
    runManifest('at-start', start.toISOString())
    runManifest('at-now', new Date(Date.now() + 1000).toISOString())
    runManifest('future', new Date(Date.now() + 86400000).toISOString())
    runManifest('invalid', 'not-a-date')
    const { getStats } = await data()
    const stats = getStats(7) as Record<string, unknown>
    const charter = (stats.runsByCharter as Array<Record<string, unknown>>).find((row) => row.charter === 'windowed')
    expect(charter?.count).toBe(1)
  })

  it('keeps Active Now global when an active run is older than every selected window', async () => {
    runManifest('old-running', '2020-01-01T00:00:00.000Z', { completed: null, outcome: null, team_state: 'running' })
    const { getStats } = await data()
    for (const days of [7, 14, 30] as const) {
      expect((getStats(days) as Record<string, unknown>).activeRuns).toBeGreaterThanOrEqual(1)
    }
  })

  it('uses selected runs for cost and success rate while excluding active/suspended from the denominator', async () => {
    const now = Date.now()
    runManifest('success', new Date(now - 1000).toISOString(), { usage: { total_cost: 3, per_agent: [] } })
    runManifest('rejected', new Date(now - 1000).toISOString(), { outcome: 'rejected', usage: { total_cost: 4, per_agent: [] } })
    runManifest('running', new Date(now - 1000).toISOString(), { completed: null, outcome: null, team_state: 'running', usage: { total_cost: 9, per_agent: [] } })
    const { getStats } = await data()
    const stats = getStats(7) as Record<string, unknown>
    // The active fixture has no observed usage cost, so only the two completed rows contribute.
    expect(stats.totalCost).toBe(7)
    expect(stats.successRate).toBe(50)
  })

  it('assigns offset timestamps to their UTC day and preserves zero-filled lifecycle/cost rows', async () => {
    runManifest('offset', new Date().toISOString().replace('Z', '-04:00'), { usage: { total_cost: 0, per_agent: [] } })
    const { getStats } = await data()
    const stats = getStats(7) as Record<string, unknown>
    const days = stats.runsByDay as Array<Record<string, unknown>>
    expect(days).toHaveLength(7)
    expect(days.every((day) => typeof day.date === 'string' && typeof day.total === 'number')).toBe(true)
    expect((stats.costByDay as Array<Record<string, unknown>>).every((day) => typeof day.cost === 'number')).toBe(true)
  })
})

// Job-duration decomposition contract: these tests intentionally exercise the
// data boundary rather than the pure arithmetic helper. They remain RED until
// summaries materialize durationBreakdown.
describe('run duration decomposition in summaries and details', () => {
  function writeLedger(charter: string, runId: string, subtasks: unknown[]): void {
    const session = path.join(root, charter, runId, 'session')
    fs.mkdirSync(session, { recursive: true })
    fs.writeFileSync(path.join(session, 'task-ledger.json'), JSON.stringify({ task: 'duration task', subtasks }))
  }

  function durationManifest(charter: string, runId: string, overrides: Record<string, unknown> = {}) {
    return {
      charter,
      kind: 'team',
      run_id: runId,
      task: 'duration task',
      workDir: '/tmp',
      started: '2026-07-11T10:00:00.000Z',
      completed: '2026-07-11T10:10:00.000Z',
      outcome: 'success',
      team_state: 'completed',
      members: [],
      ...overrides,
    }
  }

  function record(value: unknown): Record<string, any> {
    return value as Record<string, any>
  }

  it('materializes the same complete exact-wall breakdown in list summaries and detail', async () => {
    writeManifest(root, 'duration', 'exact', durationManifest('duration', 'exact'))
    const { listRunsPage, getRun } = await data()
    const summary = listRunsPage({ charter: 'duration', page: 1, page_size: 20 }).items[0] as any
    const detail = record(getRun('duration', 'exact'))
    expect(summary.durationBreakdown).toEqual({
      wallClockMs: 600_000, processingMs: null, idleMs: null,
      wallClockQuality: 'exact', processingQuality: 'unavailable', idleQuality: 'unavailable',
      wallClockSource: 'manifest', processingSource: 'none', idleSource: 'none',
    })
    expect(summary.durationMs).toBe(600_000)
    expect(detail.durationBreakdown).toEqual(summary.durationBreakdown)
    expect(detail.durationMs).toBe(summary.durationMs)
  })

  it('derives heuristic task processing and idle while preserving durationMs as a wall alias', async () => {
    writeManifest(root, 'duration', 'ledger', durationManifest('duration', 'ledger'))
    writeLedger('duration', 'ledger', [
      { id: 'one', step: 'one', assignee: 'a', status: 'done', started_at: '2026-07-11T10:01:00.000Z', completed_at: '2026-07-11T10:04:00.000Z' },
      { id: 'two', step: 'two', assignee: 'b', status: 'failed', started_at: '2026-07-11T10:03:00.000Z', completed_at: '2026-07-11T10:06:00.000Z' },
    ])
    const { getRun } = await data()
    expect(record(getRun('duration', 'ledger'))).toMatchObject({
      durationMs: 600_000,
      durationBreakdown: expect.objectContaining({ processingMs: 300_000, idleMs: 300_000, processingQuality: 'heuristic', processingSource: 'task-ledger', idleQuality: 'heuristic' }),
    })
  })

  it.each(['starting', 'running', 'suspended'] as const)('emits a numeric live wall alias for active %s runs', async (status) => {
    writeManifest(root, 'duration-active', status, durationManifest('duration-active', status, { completed: null, outcome: null, team_state: status }))
    const { getRun } = await data()
    const run = record(getRun('duration-active', status))
    expect(run.durationMs).toEqual(expect.any(Number))
    expect(run.durationBreakdown).toEqual(expect.objectContaining({ wallClockQuality: 'heuristic', wallClockSource: 'manifest' }))
    expect(run.durationMs).toBe(run.durationBreakdown.wallClockMs)
  })

  it.each(['failed', 'killed', 'partial', 'rejected'] as const)('does not estimate terminal %s without completion', async (status) => {
    writeManifest(root, 'duration-terminal', status, durationManifest('duration-terminal', status, { completed: null, outcome: status === 'rejected' ? 'rejected' : status === 'partial' ? 'partial' : 'error', team_state: status === 'partial' || status === 'rejected' ? undefined : status }))
    const { getRun } = await data()
    const run = record(getRun('duration-terminal', status))
    expect(run.durationMs).toBeUndefined()
    expect(run.durationBreakdown).toEqual(expect.objectContaining({ wallClockMs: null, wallClockQuality: 'unavailable' }))
  })

  it('keeps processing intervals useful without wall boundaries and leaves idle null', async () => {
    writeManifest(root, 'duration-invalid', 'intervals', durationManifest('duration-invalid', 'intervals', { started: 'not-a-date', completed: null, team_state: 'running', outcome: null }))
    writeLedger('duration-invalid', 'intervals', [{ id: 'one', step: 'one', assignee: 'a', status: 'done', started_at: '2026-07-11T10:01:00.000Z', completed_at: '2026-07-11T10:04:00.000Z' }])
    const { getRun } = await data()
    expect(record(getRun('duration-invalid', 'intervals')).durationBreakdown).toEqual(expect.objectContaining({ wallClockMs: null, processingMs: 180_000, idleMs: null }))
  })

  it('includes retries and failed attempts, excludes skipped/pending/open running, and unions duplicates', async () => {
    writeManifest(root, 'duration-ledger', 'statuses', durationManifest('duration-ledger', 'statuses'))
    writeLedger('duration-ledger', 'statuses', [
      { id: 'done', step: 'done', assignee: 'a', status: 'done', started_at: '2026-07-11T10:01:00.000Z', completed_at: '2026-07-11T10:02:00.000Z' },
      { id: 'failed', step: 'failed', assignee: 'a', status: 'failed', started_at: '2026-07-11T10:03:00.000Z', completed_at: '2026-07-11T10:04:00.000Z' },
      { id: 'retry', step: 'retry', assignee: 'a', status: 'done', retry_of: 'failed', started_at: '2026-07-11T10:04:00.000Z', completed_at: '2026-07-11T10:05:00.000Z' },
      { id: 'duplicate', step: 'duplicate', assignee: 'a', status: 'done', started_at: '2026-07-11T10:03:00.000Z', completed_at: '2026-07-11T10:04:00.000Z' },
      { id: 'skipped', step: 'skipped', assignee: 'a', status: 'skipped', started_at: '2026-07-11T10:05:00.000Z', completed_at: '2026-07-11T10:06:00.000Z' },
      { id: 'pending', step: 'pending', assignee: 'a', status: 'pending', started_at: '2026-07-11T10:06:00.000Z', completed_at: '2026-07-11T10:07:00.000Z' },
      { id: 'open', step: 'open', assignee: 'a', status: 'running', started_at: '2026-07-11T10:07:00.000Z' },
    ])
    const { getRun } = await data()
    expect(record(getRun('duration-ledger', 'statuses')).durationBreakdown.processingMs).toBe(180_000)
  })

  it('falls back to deduplicated per-agent usage before members and accepts nested/legacy elapsed fields', async () => {
    writeManifest(root, 'duration-usage', 'fallback', durationManifest('duration-usage', 'fallback', { usage: { total_cost: 1, per_agent: [
      { cname: 'writer', agent: 'writer-old', usage: { elapsedMs: 100_000 } }, { cname: 'writer', agent: 'writer-old', elapsedMs: 70_000 }, { agent: 'reviewer', elapsedMs: 50_000 }, { agent: '', elapsedMs: 999_000 },
    ] }, members: [{ agent: 'writer', cname: 'writer', role: 'specialist', usage: { turns: 1, input: 1, output: 1, cost: 1, elapsedMs: 900_000 } }] }))
    const { getRun } = await data()
    expect(record(getRun('duration-usage', 'fallback')).durationBreakdown).toEqual(expect.objectContaining({ processingMs: 150_000, processingQuality: 'heuristic', processingSource: 'member-usage', idleMs: 450_000 }))
  })

  it('falls back to member elapsed values when per-agent values are all invalid and preserves zero', async () => {
    writeManifest(root, 'duration-usage', 'members', durationManifest('duration-usage', 'members', {
      usage: { total_cost: 1, per_agent: [{ agent: 'bad', elapsedMs: Number.NaN }, { agent: 'negative', elapsedMs: -1 }] },
      members: [
        { agent: 'zero', cname: '', role: 'specialist', usage: { turns: 1, input: 1, output: 1, cost: 1, elapsedMs: 0 } },
        { agent: 'valid', cname: 'valid', role: 'specialist', usage: { turns: 1, input: 1, output: 1, cost: 1, elapsedMs: 120_000 } },
      ],
    }))
    const { getRun } = await data()
    expect(record(getRun('duration-usage', 'members')).durationBreakdown).toEqual(expect.objectContaining({ processingMs: 120_000, processingSource: 'member-usage' }))
  })

  it('uses member usage as an active-run fallback when no completed task interval exists', async () => {
    writeManifest(root, 'duration-usage', 'active', durationManifest('duration-usage', 'active', {
      completed: null, outcome: null, team_state: 'running',
      usage: { total_cost: 1, per_agent: [{ cname: 'writer', usage: { elapsedMs: 120_000 } }] },
    }))
    const { getRun } = await data()
    expect(record(getRun('duration-usage', 'active')).durationBreakdown).toEqual(expect.objectContaining({ processingMs: 120_000, processingSource: 'member-usage' }))
  })

  it('does not combine member usage with any valid task interval', async () => {
    writeManifest(root, 'duration-precedence', 'task-wins', durationManifest('duration-precedence', 'task-wins', { usage: { total_cost: 1, per_agent: [{ agent: 'a', elapsedMs: 500_000 }] } }))
    writeLedger('duration-precedence', 'task-wins', [{ id: 'task', step: 'task', assignee: 'a', status: 'done', started_at: '2026-07-11T10:01:00.000Z', completed_at: '2026-07-11T10:02:00.000Z' }])
    const { getRun } = await data()
    expect(record(getRun('duration-precedence', 'task-wins')).durationBreakdown).toEqual(expect.objectContaining({ processingMs: 60_000, processingSource: 'task-ledger' }))
  })

  it('reads task-ledger once while building progress and duration and never reads communication JSONL', async () => {
    writeManifest(root, 'duration-cache', 'one-read', durationManifest('duration-cache', 'one-read'))
    writeLedger('duration-cache', 'one-read', [{ id: 'task', step: 'task', assignee: 'a', status: 'done', started_at: '2026-07-11T10:01:00.000Z', completed_at: '2026-07-11T10:02:00.000Z' }])
    const spy = vi.spyOn(fs, 'readFileSync')
    const { listRunsPage } = await data()
    const item = listRunsPage({ charter: 'duration-cache', page: 1, page_size: 20 }).items[0] as any
    const ledgerReads = spy.mock.calls.filter(([file]) => String(file).endsWith('task-ledger.json'))
    const jsonlReads = spy.mock.calls.filter(([file]) => String(file).endsWith('.jsonl'))
    expect(item.taskProgress).toEqual(expect.objectContaining({ done: 1 }))
    expect(item.durationBreakdown.processingMs).toBe(60_000)
    expect(ledgerReads).toHaveLength(1)
    expect(jsonlReads).toHaveLength(0)
  })
})

// Branch coverage for strict ledger timing metadata and safe fallbacks.
describe('task ledger timing metadata normalization', () => {
  function writeRawLedger(charter: string, runId: string, value: unknown): void {
    const session = path.join(root, charter, runId, 'session')
    fs.mkdirSync(session, { recursive: true })
    fs.writeFileSync(path.join(session, 'task-ledger.json'), JSON.stringify(value))
  }

  it('retains valid V1 timing metadata and provenance fields', async () => {
    writeManifest(root, 'metadata', 'valid', { charter: 'metadata', kind: 'team', run_id: 'valid', task: 'valid', started: '2026-01-01T00:00:00Z', team_state: 'running', members: [] })
    writeRawLedger('metadata', 'valid', { schema_version: 1, task: 'valid', subtasks: [{ id: 'one', step: 'plan', assignee: 'planner', status: 'done', wallDurationMs: 100, activeDurationMs: 50, durationSource: 'member-usage' }] })
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('metadata', 'valid')?.subtasks[0]).toMatchObject({ wallDurationMs: 100, activeDurationMs: 50, durationSource: 'member-usage' })
  })

  it('rejects invalid V1 timing metadata safely through the legacy normalizer', async () => {
    writeRawLedger('metadata', 'invalid', { schema_version: 1, task: 'invalid', subtasks: [{ id: 'one', step: 'plan', assignee: 'planner', status: 'done', wallDurationMs: 'bad', activeDurationMs: -1, durationSource: 'unknown-source' }] })
    const { getRunTaskLedger } = await data()
    const ledger = getRunTaskLedger('metadata', 'invalid')
    expect(ledger?.subtasks[0]).toMatchObject({ id: 'one', status: 'done' })
    expect(ledger?.subtasks[0].wallDurationMs).toBeUndefined()
    expect(ledger?.subtasks[0].activeDurationMs).toBe(-1)
    expect(ledger?.subtasks[0].durationSource).toBeUndefined()
  })

  it('normalizes bare-array ledgers and refuses primitive or unknown-schema payloads', async () => {
    writeRawLedger('metadata', 'array', [{ id: 'one', name: 'plan', agent: 'planner', status: 'done' }])
    writeRawLedger('metadata', 'primitive', 42)
    writeRawLedger('metadata', 'future', { schema_version: 99, task: 'future', subtasks: [] })
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('metadata', 'array')).toMatchObject({ task: '', subtasks: [{ id: 'one', step: 'plan', assignee: 'planner' }] })
    expect(getRunTaskLedger('metadata', 'primitive')).toBeNull()
    expect(getRunTaskLedger('metadata', 'future')).toBeNull()
  })
})
