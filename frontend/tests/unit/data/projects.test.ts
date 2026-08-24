import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir, writeManifest } from '../test-fs'

// Project grouping is intentionally exercised through the public filesystem APIs.
// These tests are written before the implementation and should fail until the
// project metadata resolver and project aggregation are available.
import { vi } from 'vitest'
vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string

beforeEach(() => {
  vi.resetModules()
  root = tempDir('hangar-projects-')
  process.env.AGENT_TEAMS_DIR = root
})

afterEach(() => {
  vi.useRealTimers()
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
})

async function data(): Promise<Record<string, any>> {
  return import('@/lib/data/runs') as Promise<Record<string, any>>
}

function manifest(charter: string, runId: string, overrides: Record<string, unknown> = {}) {
  return {
    charter,
    kind: 'team',
    run_id: runId,
    task: `${charter} ${runId}`,
    started: '2026-08-04T10:00:00.000Z',
    completed: '2026-08-04T10:05:00.000Z',
    outcome: 'success',
    team_state: 'completed',
    members: [],
    ...overrides,
  }
}

function launch(runId: string, value: unknown) {
  const session = path.join(root, 'c', runId, 'session')
  fs.mkdirSync(session, { recursive: true })
  fs.writeFileSync(path.join(session, 'launch.json'), JSON.stringify(value))
}

function writeRawManifest(charter: string, runId: string, value: string) {
  const session = path.join(root, charter, runId, 'session')
  fs.mkdirSync(session, { recursive: true })
  fs.writeFileSync(path.join(session, 'manifest.json'), value)
}

function requireFunction(api: Record<string, any>, name: string): (...args: any[]) => any {
  expect(api[name], `${name} must be part of the public data API`).toEqual(expect.any(Function))
  return api[name]
}

describe('project metadata normalization and fallback', () => {
  it('normalizes target metadata using trim, slash conversion, and POSIX basename', async () => {
    writeManifest(root, 'c', 'normalize', manifest('c', 'normalize', {
      worktrees: [{ kind: 'target', repoDir: '  C:\\Users\\alice\\project\\  ' }],
      workDir: '/must-not-be-used',
    }))
    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 10 })
    expect(result.items[0]).toMatchObject({ project: 'project', targetDir: 'project' })
  })

  it('uses target then shared then any worktree then launch target, without using workDir', async () => {
    writeManifest(root, 'c', 'target', manifest('c', 'target', {
      workDir: '/wrong/workdir',
      worktrees: [
        { kind: 'shared', repoDir: '/repo/shared' },
        { kind: 'target', repoDir: '/repo/target' },
        { kind: 'member', repoDir: '/repo/member' },
      ],
    }))
    writeManifest(root, 'c', 'shared', manifest('c', 'shared', {
      workDir: '/wrong/workdir', worktrees: [{ kind: 'shared', repoDir: '/repo/shared' }],
    }))
    writeManifest(root, 'c', 'any', manifest('c', 'any', {
      workDir: '/wrong/workdir', worktrees: [{ kind: 'member', repoDir: '/repo/member' }],
    }))
    writeManifest(root, 'c', 'launch', manifest('c', 'launch', { workDir: '/wrong/workdir' }))
    launch('launch', { target_dir: '/repo/launched' })

    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 10 })
    expect(Object.fromEntries(result.items.map((run: any) => [run.run_id, run.project]))).toEqual({
      target: 'target', shared: 'shared', any: 'member', launch: 'launched',
    })
    expect(result.items.every((run: any) => run.project === run.targetDir)).toBe(true)
    expect(result.items.every((run: any) => run.project !== 'workdir')).toBe(true)
  })

  it('falls through malformed candidates and omits both fields when every candidate is invalid', async () => {
    writeManifest(root, 'c', 'fallback', manifest('c', 'fallback', {
      worktrees: [
        { kind: 'target', repoDir: 42 },
        { kind: 'shared', repoDir: '   ' },
        { kind: 'member', repoDir: '/repo/fallback' },
      ],
    }))
    writeManifest(root, 'c', 'invalid', manifest('c', 'invalid', {
      worktrees: [
        null,
        { kind: 'target', repoDir: '/repo/__none__' },
        { kind: 'shared', repoDir: '/repo/.' },
      ],
    }))
    launch('invalid', { target_dir: '../..' })

    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 10 })
    expect(result.items.find((run: any) => run.run_id === 'fallback')).toMatchObject({
      project: 'fallback', targetDir: 'fallback',
    })
    const invalid = result.items.find((run: any) => run.run_id === 'invalid') as any
    expect(invalid).not.toHaveProperty('project')
    expect(invalid).not.toHaveProperty('targetDir')
  })

  it('keeps literal basename null as a named project while null means unassigned', async () => {
    writeManifest(root, 'c', 'named-null', manifest('c', 'named-null', {
      worktrees: [{ kind: 'target', repoDir: '/repo/null' }],
    }))
    writeManifest(root, 'c', 'unassigned', manifest('c', 'unassigned'))

    const { listRunsPage } = await data()
    const result = listRunsPage({ page: 1, page_size: 10 })
    expect(result.items.find((run: any) => run.run_id === 'named-null')).toMatchObject({
      project: 'null', targetDir: 'null',
    })
    expect(result.items.find((run: any) => run.run_id === 'unassigned')).not.toHaveProperty('project')
  })

  it.each(['', ' ', '.', '..', '__none__', '\u0000bad', 'bad\u007f', 'x'.repeat(256)])(
    'rejects unsafe normalized project candidate %j', async (candidate) => {
      const repoDir = candidate.trim() === '' ? candidate : `/repo/${candidate}`
      writeManifest(root, 'c', 'unsafe', manifest('c', 'unsafe', {
        worktrees: [{ kind: 'target', repoDir }],
      }))
      const { listRunsPage } = await data()
      const run = listRunsPage({ page: 1, page_size: 10 }).items[0] as any
      expect(run).not.toHaveProperty('project')
      expect(run).not.toHaveProperty('targetDir')
    },
  )
})

describe('project aggregation and run filtering', () => {
  beforeEach(() => {
    const runs = [
      ['alpha-old', 'alpha', '2026-08-01T10:00:00Z', 'success', 'completed'],
      ['alpha-active', 'alpha', '2026-08-03T10:00:00Z', null, 'running'],
      ['beta-error', 'beta', '2026-08-02T10:00:00Z', 'error', 'failed'],
      ['beta-success', 'beta', '2026-08-04T10:00:00Z', 'success', 'completed'],
      ['none', null, '2026-08-05T10:00:00Z', 'rejected', 'completed'],
      ['named-null', 'null', '2026-08-06T10:00:00Z', 'success', 'completed'],
    ] as const
    for (const [runId, project, started, outcome, status] of runs) {
      writeManifest(root, 'c', runId, manifest('c', runId, {
        started, completed: status === 'running' ? null : '2026-08-06T00:00:00Z',
        outcome, team_state: status, ...(project ? { worktrees: [{ kind: 'target', repoDir: `/repo/${project}` }] } : {}),
      }))
    }
    writeManifest(root, 'd', 'tie-a', manifest('d', 'tie-a', {
      started: '2026-08-07T10:00:00Z', worktrees: [{ kind: 'target', repoDir: '/repo/tie' }],
    }))
    writeManifest(root, 'a', 'tie-b', manifest('a', 'tie-b', {
      started: '2026-08-07T10:00:00Z', worktrees: [{ kind: 'target', repoDir: '/repo/tie' }],
    }))
    writeManifest(root, 'c', 'invalid-time', manifest('c', 'invalid-time', {
      started: 'not-a-date', worktrees: [{ kind: 'target', repoDir: '/repo/alpha' }],
    }))
  })

  it('aggregates all states with active counts, success rates, newest valid run, and deterministic ties', async () => {
    const api = await data()
    const listProjectsPage = requireFunction(api, 'listProjectsPage')
    const result = listProjectsPage({ page: 1, page_size: 20 })
    expect(result.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ project: 'alpha', runCount: 3, activeRuns: 1, successRate: 100 }),
      expect.objectContaining({ project: 'beta', runCount: 2, activeRuns: 0, successRate: 50 }),
      expect.objectContaining({ project: null, runCount: 1, activeRuns: 0, successRate: 0 }),
    ]))
    const tie = result.items.find((item: any) => item.project === 'tie')
    expect(tie?.lastRun).toBe('2026-08-07T10:00:00.000Z')
    expect(result.items.find((item: any) => item.project === 'alpha')?.lastRun).toBe('2026-08-03T10:00:00.000Z')
  })

  it('aggregates one canonical cost per run for each project, including active live cost', async () => {
    const project = { worktrees: [{ kind: 'target', repoDir: '/repo/costed' }] }
    writeManifest(root, 'costs', 'completed-team', manifest('costs', 'completed-team', {
      ...project,
      usage: {
        total_cost: 1.25,
        total: { cost: 40 },
        per_agent: [{ agent: 'worker', cost: 30, usage: { cost: 20 } }],
      },
    }))
    writeManifest(root, 'costs', 'completed-chain', {
      ...manifest('costs', 'completed-chain', project),
      kind: 'chain',
      cost: 2.5,
      steps: [{ step: 1, agent: 'worker', model: 'test', status: 'done', cost: 50 }],
    })
    writeManifest(root, 'costs', 'failed-team', manifest('costs', 'failed-team', {
      ...project, outcome: 'error', team_state: 'failed', usage: { total_cost: 3.25, per_agent: [] },
    }))
    writeManifest(root, 'costs', 'killed-team', manifest('costs', 'killed-team', {
      ...project, outcome: 'error', team_state: 'killed', usage: { total_cost: 0.5, per_agent: [] },
    }))
    writeManifest(root, 'costs', 'active-team', manifest('costs', 'active-team', {
      ...project, completed: null, outcome: null, team_state: 'running',
      usage: { total_cost: 4, per_agent: [] },
    }))

    const api = await data()
    const result = requireFunction(api, 'listProjectsPage')({ page: 1, page_size: 20 })
    const costed = result.items.find((item: any) => item.project === 'costed')

    expect(costed?.totalCost).toBeCloseTo(11.5)
  })

  it('returns zero for missing or unusable project costs without corrupting valid totals', async () => {
    const project = { worktrees: [{ kind: 'target', repoDir: '/repo/resilient' }] }
    writeManifest(root, 'invalid-costs', 'missing', manifest('invalid-costs', 'missing', project))
    writeManifest(root, 'invalid-costs', 'null', manifest('invalid-costs', 'null', {
      ...project, usage: { total_cost: null, per_agent: [] },
    }))
    writeManifest(root, 'invalid-costs', 'malformed', manifest('invalid-costs', 'malformed', {
      ...project, usage: { total_cost: 'not-a-number', per_agent: [] },
    }))
    writeManifest(root, 'invalid-costs', 'negative', manifest('invalid-costs', 'negative', {
      ...project, usage: { total_cost: -5, per_agent: [] },
    }))
    writeManifest(root, 'invalid-costs', 'valid', manifest('invalid-costs', 'valid', {
      ...project, usage: { total_cost: 7.75, per_agent: [] },
    }))
    // JSON.stringify converts NaN and Infinity to null. An overflowing numeric
    // literal remains valid JSON but JSON.parse materializes it as Infinity.
    writeRawManifest('invalid-costs', 'nonfinite', JSON.stringify(manifest('invalid-costs', 'nonfinite', {
      ...project, usage: { total_cost: 0, per_agent: [] },
    })).replace('"total_cost":0', '"total_cost":1e400'))

    const api = await data()
    const result = requireFunction(api, 'listProjectsPage')({ page: 1, page_size: 20 })
    const resilient = result.items.find((item: any) => item.project === 'resilient')

    expect(resilient?.totalCost).toBeCloseTo(7.75)
    expect(Number.isFinite(resilient?.totalCost)).toBe(true)
    expect(resilient?.totalCost).toBeGreaterThanOrEqual(0)
  })

  it('aggregates an independent total for Unassigned runs', async () => {
    writeManifest(root, 'unassigned-costs', 'assigned', manifest('unassigned-costs', 'assigned', {
      worktrees: [{ kind: 'target', repoDir: '/repo/assigned-costs' }],
      usage: { total_cost: 20, per_agent: [] },
    }))
    writeManifest(root, 'unassigned-costs', 'unassigned-one', manifest('unassigned-costs', 'unassigned-one', {
      usage: { total_cost: 1.5, per_agent: [] },
    }))
    writeManifest(root, 'unassigned-costs', 'unassigned-two', manifest('unassigned-costs', 'unassigned-two', {
      usage: { total_cost: 2.25, per_agent: [] },
    }))

    const api = await data()
    const result = requireFunction(api, 'listProjectsPage')({ page: 1, page_size: 20 })

    expect(result.items.find((item: any) => item.project === null)?.totalCost).toBeCloseTo(3.75)
    expect(result.items.find((item: any) => item.project === 'assigned-costs')?.totalCost).toBeCloseTo(20)
  })

  it('calculates complete project totals before paginating project rows', async () => {
    for (const [runId, amount] of [['one', 1.25], ['two', 2.5], ['three', 3.75]] as const) {
      writeManifest(root, 'pagination-costs', runId, manifest('pagination-costs', runId, {
        worktrees: [{ kind: 'target', repoDir: '/repo/all-costs' }],
        usage: { total_cost: amount, per_agent: [] },
      }))
    }
    writeManifest(root, 'pagination-costs', 'other', manifest('pagination-costs', 'other', {
      worktrees: [{ kind: 'target', repoDir: '/repo/other-costs' }],
      usage: { total_cost: 100, per_agent: [] },
    }))

    const api = await data()
    const firstPage = requireFunction(api, 'listProjectsPage')({ page: 1, page_size: 1 })

    expect(firstPage.items).toHaveLength(1)
    expect(firstPage.items[0]).toMatchObject({ project: 'all-costs', runCount: 3 })
    expect(firstPage.items[0].totalCost).toBeCloseTo(7.5)
  })

  it('sorts by run count descending then name ascending, placing Unassigned last', async () => {
    const api = await data()
    const listProjectsPage = requireFunction(api, 'listProjectsPage')
    const result = listProjectsPage({ page: 1, page_size: 20 })
    expect(result.items.map((item: any) => item.project)).toEqual([
      'alpha', 'beta', 'tie', 'null', null,
    ])
  })

  it('omits lastRun when every started timestamp in a project is invalid', async () => {
    writeManifest(root, 'z', 'bad-time', manifest('z', 'bad-time', {
      started: 'not-a-date', worktrees: [{ kind: 'target', repoDir: '/repo/bad-time' }],
    }))
    const api = await data()
    const listProjectsPage = requireFunction(api, 'listProjectsPage')
    const bad = listProjectsPage({ page: 1, page_size: 20 }).items.find((item: any) => item.project === 'bad-time')
    expect(bad).toMatchObject({ runCount: 1, activeRuns: 0 })
    expect(bad).not.toHaveProperty('lastRun')
  })

  it('counts before pagination and returns defensive copies', async () => {
    const api = await data()
    const listProjectsPage = requireFunction(api, 'listProjectsPage')
    const first = listProjectsPage({ page: 1, page_size: 2 })
    expect(first).toMatchObject({ total: 5, page: 1, page_size: 2 })
    ;(first.items[0] as any).runCount = 999
    const again = listProjectsPage({ page: 1, page_size: 2 })
    expect((again.items[0] as any).runCount).not.toBe(999)
  })

  it('filters runs by undefined, an exact named project, and null unassigned without conflating literal null', async () => {
    const { listRunsPage } = await data()
    expect(listRunsPage({ page: 1, page_size: 20 }).total).toBe(9)
    expect(listRunsPage({ project: 'alpha', page: 1, page_size: 20 }).items.every((run: any) => run.project === 'alpha')).toBe(true)
    expect(listRunsPage({ project: null, page: 1, page_size: 20 }).items).toHaveLength(1)
    expect(listRunsPage({ project: 'null', page: 1, page_size: 20 }).items).toHaveLength(1)
  })

  it('searches project labels including the Unassigned label case-insensitively', async () => {
    const { listRunsPage } = await data()
    expect(listRunsPage({ search: 'ALPHA', page: 1, page_size: 20 }).total).toBe(3)
    expect(listRunsPage({ search: 'unassigned', page: 1, page_size: 20 }).items).toHaveLength(1)
    expect(listRunsPage({ search: 'null', page: 1, page_size: 20 }).items).toHaveLength(1)
  })

  it('composes project, charter, status, search, and pagination filters', async () => {
    const { listRunsPage } = await data()
    const result = listRunsPage({ project: 'alpha', charter: 'c', status: 'completed', search: 'alpha', page: 1, page_size: 1 })
    expect(result.total).toBe(2)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({ project: 'alpha', charter: 'c', status: 'completed' })
  })

  it('reuses one shared snapshot for project aggregation and invalidates after filesystem changes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'))
    const api = await data()
    const listRunsPage = api.listRunsPage as (options: any) => any
    const listProjectsPage = requireFunction(api, 'listProjectsPage')
    const diagnostics = api.getRunCollectionDiagnostics as () => { traversals: number; summaryMaterializations: number }
    const reset = api.resetRunCollectionDiagnostics as () => void
    reset()
    listRunsPage({ page: 1, page_size: 20 })
    const before = diagnostics().traversals
    const summariesBefore = diagnostics().summaryMaterializations
    listProjectsPage({ page: 1, page_size: 20 })
    expect(diagnostics().traversals).toBe(before)
    expect(diagnostics().summaryMaterializations).toBe(summariesBefore)
    writeManifest(root, 'c', 'new', manifest('c', 'new', {
      worktrees: [{ kind: 'target', repoDir: '/repo/new-project' }],
    }))
    expect(listProjectsPage({ page: 1, page_size: 20 }).total).toBe(6)
    expect(diagnostics().traversals).toBeGreaterThan(before)
  })
})
