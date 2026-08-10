import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir, writeManifest } from '../test-fs'
import * as runModule from '@/lib/data/runs'
import * as modelModule from '@/lib/data/models'

vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string

function manifest(charter: string, runId: string, overrides: Record<string, unknown> = {}) {
  return {
    charter,
    kind: 'team',
    run_id: runId,
    task: `${charter} ${runId}`,
    started: new Date().toISOString(),
    completed: new Date().toISOString(),
    outcome: 'success',
    team_state: 'completed',
    members: [],
    usage: { total_cost: 1, per_agent: [] },
    ...overrides,
  }
}

function addRun(charter: string, runId: string, overrides: Record<string, unknown> = {}) {
  writeManifest(root, charter, runId, manifest(charter, runId, overrides))
}

function memberSession(charter: string, runId: string) {
  const session = path.join(root, charter, runId, 'session')
  fs.writeFileSync(
    path.join(session, 'member.jsonl'),
    JSON.stringify({ type: 'message', message: { usage: { cost: { total: 4 } } } }) + '\n'
  )
}

beforeEach(() => {
  runModule.clearRunCollectionCache()
  runModule.resetRunCollectionDiagnostics()
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
  root = tempDir()
  process.env.AGENT_TEAMS_DIR = root
  delete process.env.HANGAR_RUN_SIGNATURE_MODE
})

afterEach(() => {
  vi.useRealTimers()
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function data(): Promise<typeof import('@/lib/data/runs')> {
  return runModule
}

async function models(): Promise<typeof import('@/lib/data/models')> {
  return modelModule
}

function manifestReads(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.filter(([file]) => String(file).endsWith('manifest.json'))
}

function sessionFileReads(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.filter(([file]) => String(file).endsWith('.jsonl'))
}

function memberSessionReads(spy: { mock: { calls: unknown[][] } }, memberPath: string) {
  return spy.mock.calls.filter(([file]) => String(file) === memberPath)
}

function runCollectionOrderHarness(): void {
  const childRoot = path.join(process.cwd(), '.run-collection-child-root')
  fs.rmSync(childRoot, { recursive: true, force: true })
  fs.mkdirSync(childRoot, { recursive: true })
  writeManifest(childRoot, 'one', '001', manifest('one', '001'))
  writeManifest(childRoot, 'two', '002', manifest('two', '002'))
  const sourceRoot = path.resolve(process.cwd(), 'src/lib/data')
  const harnessPath = path.join(process.cwd(), 'tests/unit/.collection-order-harness.test.ts')
  const configPath = path.join(process.cwd(), 'vitest.config.ts')
  const runPath = JSON.stringify(path.join(sourceRoot, 'runs.ts'))
  const charterPath = JSON.stringify(path.join(sourceRoot, 'charters.ts'))
  const modelPath = JSON.stringify(path.join(sourceRoot, 'models.ts'))
  fs.writeFileSync(harnessPath, `
import { expect, it, vi } from 'vitest'
import * as run from ${runPath}
import * as charter from ${charterPath}
import * as model from ${modelPath}
vi.mock('server-only', () => ({}))

it('shares one isolated run snapshot across every collection facade', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
  const calls: Record<string, () => unknown> = {
    stats: () => run.getStats(),
    runs: () => run.listRunsPage({ page_size: 20 }),
    charters: () => charter.collectAllCharters(),
    models: () => model.getModelStats(),
  }
  const order = process.env.PERF_ORDER === 'reverse'
    ? ['models', 'charters', 'runs', 'stats']
    : ['stats', 'runs', 'charters', 'models']
  run.resetRunCollectionDiagnostics()
  for (const endpoint of order) calls[endpoint]()
  const diagnostics = run.getRunCollectionDiagnostics()
  expect(diagnostics.traversals).toBe(1)
  expect(diagnostics.summaryMaterializations).toBe(2)
  vi.useRealTimers()
})
`)
  try {
    for (const order of ['forward', 'reverse']) {
      execFileSync(process.execPath, [
        path.join(process.cwd(), 'node_modules/vitest/vitest.mjs'),
        'run',
        harnessPath,
        '--config',
        configPath,
        '--reporter=dot',
      ], {
        cwd: process.cwd(),
        env: { ...process.env, AGENT_TEAMS_DIR: childRoot, PERF_ORDER: order },
        stdio: 'pipe',
      })
    }
  } finally {
    fs.rmSync(harnessPath, { force: true })
    fs.rmSync(childRoot, { recursive: true, force: true })
  }
}

describe.sequential('shared run collection performance contract', () => {
  it('exports a TTL snapshot collector and diagnostics reset hook', async () => {
    const run = await data()
    expect(run.RUN_SNAPSHOT_TTL_MS).toBe(1000)
    expect(run.ACTIVE_LIVE_COST_TTL_MS).toBe(250)
    expect(run.collectRunRecords).toEqual(expect.any(Function))
    expect(run.clearRunCollectionCache).toEqual(expect.any(Function))
    expect(run.getRunCollectionDiagnostics).toEqual(expect.any(Function))
    expect(run.resetRunCollectionDiagnostics).toEqual(expect.any(Function))
  })

  it('shares one filesystem traversal regardless of endpoint order in an isolated process', () => {
    runCollectionOrderHarness()
  })

  it('materializes summaries once and does not reread member JSONL on an ordinary cache hit', async () => {
    addRun('ordinary', 'done', {
      members: [{ agent: 'writer', cname: 'writer', role: 'specialist', session_file: 'member.jsonl' }],
    })
    memberSession('ordinary', 'done')
    const run = await data()
    const readSpy = vi.spyOn(fs, 'readFileSync')
    process.env.AGENT_TEAMS_DIR = root
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
    const first = run.collectRunRecords()
    const firstJsonl = sessionFileReads(readSpy).length
    const firstManifestReads = manifestReads(readSpy).length
    process.env.AGENT_TEAMS_DIR = root
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
    run.listRunsPage({ page_size: 20 })
    process.env.AGENT_TEAMS_DIR = root
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
    run.getStats()
    const secondJsonl = sessionFileReads(readSpy).length
    expect(first).toHaveLength(1)
    expect(firstManifestReads).toBeGreaterThan(0)
    expect(firstJsonl).toBe(0)
    expect(secondJsonl).toBe(firstJsonl)
  })

  it('rereads live cost only for active runs after the 250ms live-cost TTL', async () => {
    addRun('live', 'now', {
      completed: null,
      outcome: null,
      team_state: 'running',
      members: [{ agent: 'writer', cname: 'writer', role: 'specialist', session_file: 'member.jsonl' }],
    })
    memberSession('live', 'now')
    const run = await data()
    run.resetRunCollectionDiagnostics()
    const diagnosticsBefore = run.getRunCollectionDiagnostics()
    const readSpy = vi.spyOn(fs, 'readFileSync')
    const memberPath = path.join(root, 'live', 'now', 'session', 'member.jsonl')
    process.env.AGENT_TEAMS_DIR = root
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
    run.collectRunRecords()
    const initialMemberReads = memberSessionReads(readSpy, memberPath).length
    const initialDiagnostics = run.getRunCollectionDiagnostics()
    expect(initialMemberReads).toBeGreaterThan(0)
    expect(initialDiagnostics.traversals - diagnosticsBefore.traversals).toBe(1)
    expect(initialDiagnostics.summaryMaterializations - diagnosticsBefore.summaryMaterializations).toBe(1)

    process.env.AGENT_TEAMS_DIR = root
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'))
    run.collectRunRecords()
    expect(memberSessionReads(readSpy, memberPath)).toHaveLength(initialMemberReads)
    const afterImmediate = run.getRunCollectionDiagnostics()
    expect(afterImmediate.traversals - initialDiagnostics.traversals).toBe(0)
    expect(afterImmediate.summaryMaterializations - initialDiagnostics.summaryMaterializations).toBe(0)

    process.env.AGENT_TEAMS_DIR = root
    vi.setSystemTime(new Date('2024-01-01T00:00:00.249Z'))
    run.collectRunRecords()
    expect(memberSessionReads(readSpy, memberPath)).toHaveLength(initialMemberReads)

    vi.advanceTimersByTime(1)
    process.env.AGENT_TEAMS_DIR = root
    vi.setSystemTime(new Date('2024-01-01T00:00:00.250Z'))
    run.collectRunRecords()
    expect(memberSessionReads(readSpy, memberPath).length).toBeGreaterThan(initialMemberReads)
  })

  it('isolates cached snapshots by root and by charter filter', async () => {
    addRun('alpha', 'a')
    const run = await data()
    const alpha = run.collectRunRecords({ charter: 'alpha' })
    const all = run.collectRunRecords()
    expect(alpha).toHaveLength(1)
    expect(all).toHaveLength(1)

    const originalRoot = root
    const otherRoot = tempDir()
    try {
      process.env.AGENT_TEAMS_DIR = otherRoot
      writeManifest(otherRoot, 'beta', 'b', manifest('beta', 'b'))
      const beta = run.collectRunRecords()
      expect(beta.map((record) => record.summary.charter)).toContain('beta')
      expect(beta.map((record) => record.summary.charter)).not.toContain('alpha')
    } finally {
      root = originalRoot
      fs.rmSync(otherRoot, { recursive: true, force: true })
    }
  })

  it('invalidates a snapshot when a run is added, removed, or activity metadata changes', async () => {
    addRun('mutable', 'one')
    const run = await data()
    run.resetRunCollectionDiagnostics()
    const diagnosticsBefore = run.getRunCollectionDiagnostics()
    expect(run.listRunsPage({ page_size: 20 }).total).toBe(1)
    addRun('mutable', 'two')
    expect(run.listRunsPage({ page_size: 20 }).total).toBe(2)
    fs.rmSync(path.join(root, 'mutable', 'one'), { recursive: true, force: true })
    expect(run.listRunsPage({ page_size: 20 }).total).toBe(1)
    const activity = path.join(root, 'mutable', 'two', 'session', 'blackboard.md')
    fs.writeFileSync(activity, 'new activity')
    expect(run.getCharterLastRun('mutable')).toBeDefined()
    const diagnosticsAfter = run.getRunCollectionDiagnostics()
    expect(diagnosticsAfter.signatureChecks - diagnosticsBefore.signatureChecks).toBeGreaterThan(0)
  })

  it('uses bounded signatures for large roots without scanning every inactive member file', async () => {
    process.env.HANGAR_RUN_SIGNATURE_MODE = 'bounded'
    for (let index = 0; index < 513; index++) addRun('large', String(index).padStart(4, '0'))
    const run = await data()
    run.resetRunCollectionDiagnostics()
    const spy = vi.spyOn(fs, 'readFileSync')
    run.collectRunRecords()
    expect(sessionFileReads(spy)).toHaveLength(0)
    expect(run.getRunCollectionDiagnostics().signatureMode).toBe('bounded')
  })

  it('returns a direct selected-charter last-run value without traversing sibling charters', async () => {
    addRun('selected', 'new')
    addRun('sibling', 'other')
    const run = await data()
    const spy = vi.spyOn(fs, 'readFileSync')
    const result = run.getCharterLastRun('selected')
    expect(result).toEqual(expect.any(String))
    const siblingReads = manifestReads(spy).filter(([file]) => String(file).includes(`${path.sep}sibling${path.sep}`))
    expect(siblingReads).toHaveLength(0)
  })

  it('returns defensive copies so nested summaries and manifests cannot poison later endpoints', async () => {
    addRun('copy', 'one', { worktrees: [{ repoDir: '/tmp/repo', nested: { value: 1 } }] })
    const run = await data()
    const records = run.collectRunRecords()
    const first = run.listRunsPage({ page_size: 20 }).items[0]
    first.taskProgress = { done: 999, total: 999, runningStep: { step: 'poison', startedAt: 'x' } }
    const worktree = records[0].manifest.worktrees?.[0] as unknown as Record<string, unknown>
    const nested = worktree.nested as Record<string, unknown>
    nested.value = 999
    const second = run.listRunsPage({ page_size: 20 }).items[0]
    expect(second.taskProgress?.done).not.toBe(999)
    const detail = run.getRun('copy', 'one')
    const detailWorktree = detail?.worktrees?.[0] as typeof worktree | undefined
    expect((detailWorktree?.nested as Record<string, unknown>).value).toBe(1)
  })

  it('preserves numeric and legacy run-id matching while rejecting mismatched charter manifests', async () => {
    addRun('numeric', '001', { run_id: '1' })
    addRun('numeric', '002', { run_id: 'other-charter-run' })
    addRun('legacy', 'legacy', { kind: 'chain', steps: [], cost: 2 })
    const run = await data()
    const items = run.listRunsPage({ page_size: 20 }).items
    expect(items.some((item) => item.run_id === '1')).toBe(true)
    expect(items.some((item) => item.run_id === 'other-charter-run')).toBe(false)
    expect(run.getRun('legacy', 'legacy')?.kind).toBe('chain')
  })

  it('keeps filter, pagination, ordering, charter aggregation, and stats consistent from one snapshot', async () => {
    const now = Date.now()
    const oldStarted = new Date(now - 2 * 86_400_000).toISOString()
    const newStarted = new Date(now - 86_400_000).toISOString()
    const otherStarted = new Date(now - 12 * 60 * 60 * 1_000).toISOString()
    addRun('filter-a', 'old', { started: oldStarted, task: 'needle old' })
    addRun('filter-a', 'new', { started: newStarted, task: 'needle new' })
    addRun('filter-b', 'other', { started: otherStarted, task: 'other' })
    const run = await data()
    const page = run.listRunsPage({ charter: 'filter-a', search: 'needle', page: 1, page_size: 1 })
    expect(page.total).toBe(2)
    expect(page.items).toHaveLength(1)
    expect(page.items[0].run_id).toBe('new')
    const stats = run.getStats()
    expect(stats.totalRuns).toBe(3)
    expect(stats.runsByCharter.find((item) => item.charter === 'filter-a')?.count).toBe(2)
    expect(run.getCharterRuns('filter-a')).toHaveLength(2)
    expect(run.getCharterRunCount('filter-a')).toBe(2)
  })

  it('uses exact charter and run_id matches when model aggregation consumes shared records', async () => {
    addRun('model-charter', '001', {
      // Keep the record just before the captured end instant; exact-now starts are excluded.
      started: new Date(Date.now() - 1_000).toISOString(),
      usage: { total_cost: 3, per_agent: [{ agent: 'a', model: 'claude-sonnet-4-6', usage: { cost: 3, turns: 1, input: 2, output: 3 } }] },
    })
    addRun('model-charter', '002', {
      run_id: '1',
      started: new Date(Date.now() - 1_000).toISOString(),
      usage: { total_cost: 7, per_agent: [{ agent: 'a', model: 'claude-sonnet-4-6', usage: { cost: 7, turns: 1, input: 2, output: 3 } }] },
    })
    const model = await models()
    const result = model.getModelStats()
    expect(result.models.find((item) => item.model === 'Sonnet 4.6')?.cost).toBe(3)
  })

  it('retains getRun detail semantics while collection records are cached', async () => {
    addRun('detail', 'run', { task: 'detail task', worktrees: [{ repoDir: '/tmp/repository' }] })
    const run = await data()
    run.collectRunRecords()
    expect(run.getRun('detail', 'run')).toMatchObject({ charter: 'detail', run_id: 'run', task: 'detail task', targetDir: 'repository' })
    expect(run.getRun('missing', 'run')).toBeNull()
  })

  it('reuses one run snapshot while projecting all three dashboard windows and model stats', async () => {
    addRun('window-cache', 'run', {
      started: new Date(Date.now() - 1_000).toISOString(),
      usage: { total_cost: 3, per_agent: [{ agent: 'a', model: 'claude-sonnet-4-6', usage: { cost: 3, turns: 1, input: 2, output: 3 } }] },
    })
    const run = await data()
    const model = await models()
    run.resetRunCollectionDiagnostics()
    run.getStats(7)
    run.getStats(14)
    run.getStats(30)
    model.getModelStats(7)
    model.getModelStats(14)
    model.getModelStats(30)
    const diagnostics = run.getRunCollectionDiagnostics()
    expect(diagnostics.traversals).toBe(1)
    expect(diagnostics.summaryMaterializations).toBe(1)
  })

  it('keeps active duration snapshots stable within the TTL and refreshes the live estimate after expiry', async () => {
    addRun('duration-cache', 'active', {
      started: new Date(Date.now() - 5_000).toISOString(), completed: null, outcome: null, team_state: 'running',
    })
    const run = await data()
    const first = run.listRunsPage({ page_size: 20 }).items[0] as any
    vi.advanceTimersByTime(run.RUN_SNAPSHOT_TTL_MS - 1)
    const withinTtl = run.listRunsPage({ page_size: 20 }).items[0] as any
    expect(withinTtl.durationMs).toBe(first.durationMs)
    vi.advanceTimersByTime(1)
    const afterTtl = run.listRunsPage({ page_size: 20 }).items[0] as any
    expect(afterTtl.durationMs).toBeGreaterThan(first.durationMs)
    expect(afterTtl.durationMs).toBe(afterTtl.durationBreakdown.wallClockMs)
  })
})
