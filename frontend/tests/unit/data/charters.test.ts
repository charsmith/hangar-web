import fs from 'fs'
import path from 'path'
import { execFileSync as nodeExecFileSync } from 'child_process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initGitRepo, installCatalogFixtures, tempDir, writeManifest } from '../test-fs'

vi.mock('server-only', () => ({}))
const git = vi.hoisted(() => ({ execFileSync: vi.fn() }))
vi.mock('child_process', async () => {
  const actual = await vi.importActual<typeof import('child_process')>('child_process')
  git.execFileSync.mockImplementation(actual.execFileSync)
  return { ...actual, execFileSync: git.execFileSync }
})

const originalEnv = { ...process.env }
let root: string
let hangar: string
let piAgents: string

beforeEach(async () => {
  const actual = await vi.importActual<typeof import('child_process')>('child_process')
  git.execFileSync.mockImplementation(actual.execFileSync)
  root = tempDir()
  ;({ hangar, piAgents } = installCatalogFixtures(root))
  process.env.HANGAR_DIR = hangar
  process.env.CHARTERS_DIR = path.join(piAgents, 'charters')
  process.env.AGENTS_DIR = path.join(piAgents, 'agents')
  process.env.PI_AGENTS_REPO_DIR = piAgents
  process.env.AGENT_TEAMS_DIR = path.join(root, 'runs')
})

afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function data() {
  return import('@/lib/data/charters') as Promise<Record<string, (...args: unknown[]) => unknown>>
}

function listItems(value: unknown): Record<string, unknown>[] {
  const result = value as Record<string, unknown>
  return (result.items ?? result) as Record<string, unknown>[]
}

function usageLine(total: number): string {
  return JSON.stringify({ type: 'message', message: { role: 'assistant', usage: { cost: { total } } } })
}

function writeSession(
  rootDir: string,
  charter: string,
  runId: string,
  members: Array<{ cname: string; agent: string; session_file: string }>,
  files: Record<string, string>
): void {
  const dir = path.join(rootDir, charter, runId, 'session')
  fs.mkdirSync(dir, { recursive: true })
  const rootManifestPath = path.join(rootDir, charter, runId, 'manifest.json')
  const rootManifest = JSON.parse(fs.readFileSync(rootManifestPath, 'utf8')) as Record<string, unknown>
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ ...rootManifest, members }))
  for (const [name, contents] of Object.entries(files)) {
    const file = path.join(dir, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, contents)
  }
}

describe('charter and agent producer-compatible resolution', () => {
  it('uses Hangar before pi_agents for both public list and detail', async () => {
    const { listCharters, getCharter } = await data()
    expect(listItems(listCharters()).filter((item) => item.name === 'duplicate')).toHaveLength(1)
    expect(getCharter('duplicate')).toMatchObject({ description: 'Hangar wins' })
  })

  it('prefers .yaml over .yml within one source', async () => {
    fs.writeFileSync(
      path.join(hangar, 'charters/duplicate.yml'),
      'kind: team\ndescription: wrong extension\n'
    )
    const { getCharter } = await data()
    expect(getCharter('duplicate')).toMatchObject({ description: 'Hangar wins' })
  })

  it('discovers standalone .yml files consistently in list and detail', async () => {
    const { listCharters, getCharter } = await data()
    expect(listItems(listCharters()).map((item) => item.name)).toEqual(
      expect.arrayContaining(['current-chain', 'team-only'])
    )
    expect(getCharter('current-chain')).not.toBeNull()
  })

  it('uses Hangar-first agent definition precedence', async () => {
    const { getAgent } = await data()
    const agent = getAgent('shared') as Record<string, unknown>
    expect(agent.description).toBe('hangar shared')
    expect(agent.filePath).toBe(path.join(hangar, 'agents/shared.md'))
  })

  it('parses current chain members before legacy steps and preserves inline null agents', async () => {
    const { getCharter } = await data()
    const current = getCharter('current-chain') as Record<string, unknown>
    expect(current.steps).toEqual([
      expect.objectContaining({ agent: 'writer' }),
      expect.objectContaining({ agent: null }),
    ])
    const legacy = getCharter('legacy-chain') as Record<string, unknown>
    expect(legacy.steps).toEqual([
      expect.objectContaining({ agent: 'legacy' }),
      expect.objectContaining({ agent: null }),
    ])
  })

  it('uses shared run-result contribution semantics for rejected and null outcomes', async () => {
    writeManifest(process.env.AGENT_TEAMS_DIR!, 'duplicate', 'success', {
      charter: 'duplicate',
      kind: 'team',
      run_id: 'success',
      task: 'x',
      workDir: '/tmp',
      started: '2026-07-11T00:00:00Z',
      completed: '2026-07-11T01:00:00Z',
      team_state: 'completed',
      outcome: 'success',
      members: [],
    })
    writeManifest(process.env.AGENT_TEAMS_DIR!, 'duplicate', 'rejected', {
      charter: 'duplicate',
      kind: 'team',
      run_id: 'rejected',
      task: 'x',
      workDir: '/tmp',
      started: '2026-07-11T00:00:00Z',
      completed: '2026-07-11T01:00:00Z',
      team_state: 'completed',
      outcome: 'rejected',
      members: [],
    })
    writeManifest(process.env.AGENT_TEAMS_DIR!, 'duplicate', 'unknown', {
      charter: 'duplicate',
      kind: 'team',
      run_id: 'unknown',
      task: 'x',
      workDir: '/tmp',
      started: '2026-07-11T00:00:00Z',
      completed: '2026-07-11T01:00:00Z',
      team_state: 'completed',
      outcome: null,
      members: [],
    })
    const { listCharters } = await data()
    const charter = listItems(listCharters()).find((item) => item.name === 'duplicate')
    expect(charter).toMatchObject({ runCount: 3, successRate: 100 / 3 })
  })

  it('paginates visible unique names while retaining the full total', async () => {
    for (let index = 0; index < 103; index++)
      fs.writeFileSync(
        path.join(piAgents, `charters/generated-${index}.yaml`),
        'kind: team\nmembers: []\n'
      )
    const { listChartersPage } = await data()
    const result = listChartersPage({ page: 2, page_size: 100 }) as Record<string, unknown>
    expect(result.items as unknown[]).toHaveLength(8)
    expect(result.total).toBe(108)
  })

  it('computes >100-run count, newest run, and success rate from all runs', async () => {
    for (let index = 0; index < 105; index++)
      writeManifest(process.env.AGENT_TEAMS_DIR!, 'duplicate', String(index), {
        charter: 'duplicate',
        kind: 'team',
        run_id: String(index),
        task: 'x',
        workDir: '/tmp',
        started: new Date(Date.UTC(2026, 6, 11, 0, index)).toISOString(),
        completed: new Date(Date.UTC(2026, 6, 11, 1, index)).toISOString(),
        team_state: 'completed',
        outcome: index === 104 ? 'rejected' : 'success',
        members: [],
      })
    const { listCharters } = await data()
    const charter = listItems(listCharters()).find((item) => item.name === 'duplicate')
    expect(charter).toMatchObject({
      runCount: 105,
      successRate: (104 / 105) * 100,
      lastRun: new Date(Date.UTC(2026, 6, 11, 0, 104)).toISOString(),
    })
  })

  it('retrieves historical charter YAML from an isolated git repository', async () => {
    initGitRepo(hangar)
    const commit = nodeExecFileSync('git', ['-C', hangar, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim()
    fs.writeFileSync(
      path.join(hangar, 'charters/duplicate.yaml'),
      'kind: team\ndescription: current\n'
    )
    const { getCharterAtCommit } = await data()
    git.execFileSync.mockClear()
    expect(getCharterAtCommit('duplicate', commit)).toContain('description: Hangar wins')
    expect(git.execFileSync).toHaveBeenCalledWith(
      'git',
      expect.arrayContaining(['show', `${commit}:charters/duplicate.yaml`]),
      expect.any(Object)
    )
  })

  it.each([
    ['', 'HEAD'],
    ['../duplicate', 'HEAD'],
    ['nested/duplicate', 'HEAD'],
    ['-duplicate', 'HEAD'],
    ['duplicate', ''],
    ['duplicate', '../HEAD'],
    ['duplicate', 'refs/heads/main'],
    ['duplicate', '-HEAD'],
  ])('rejects unsafe history input %j, %j before invoking git', async (charterName, commit) => {
    const { getCharterAtCommit } = await data()
    git.execFileSync.mockClear()
    expect(getCharterAtCommit(charterName, commit)).toBeNull()
    expect(git.execFileSync).not.toHaveBeenCalled()
  })

  it('rejects a charter read path outside the resolved git top-level before git show', async () => {
    initGitRepo(hangar)
    const outside = path.join(root, 'outside-repository')
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(outside, 'tracked'), 'outside')
    initGitRepo(outside)
    const { getCharterAtCommit } = await data()
    git.execFileSync.mockClear()
    git.execFileSync.mockImplementationOnce(() => `${outside}\n`)
    expect(getCharterAtCommit('duplicate', 'HEAD')).toBeNull()
    expect(git.execFileSync).toHaveBeenCalledTimes(1)
    expect(git.execFileSync.mock.calls[0]?.[1]).toEqual(
      expect.arrayContaining(['rev-parse', '--show-toplevel'])
    )
  })

  it('includes active liveCost and failed/killed canonical costs in CharterDetail.recentRuns', async () => {
    const runRoot = process.env.AGENT_TEAMS_DIR!
    const manifest = (runId: string, teamState: 'starting' | 'failed' | 'killed', totalCost?: number) => ({
      charter: 'duplicate', kind: 'team', run_id: runId, task: runId,
      workDir: '/tmp', started: '2026-07-11T00:00:00Z', completed: null,
      outcome: teamState === 'starting' ? 'running' : 'error', team_state: teamState,
      usage: totalCost === undefined ? { per_agent: [] } : { total_cost: totalCost, per_agent: [] },
    })
    writeManifest(runRoot, 'duplicate', 'active-history', manifest('active-history', 'starting', 20), false)
    writeSession(runRoot, 'duplicate', 'active-history', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(2.5) })
    writeManifest(runRoot, 'duplicate', 'failed-history', manifest('failed-history', 'failed'), false)
    writeSession(runRoot, 'duplicate', 'failed-history', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(3.5) })
    writeManifest(runRoot, 'duplicate', 'killed-history', manifest('killed-history', 'killed'), false)
    writeSession(runRoot, 'duplicate', 'killed-history', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': usageLine(4.5) })
    const { getCharter } = await data()
    const detail = getCharter('duplicate') as { recentRuns?: Array<Record<string, unknown>> }
    const recentRuns = detail.recentRuns ?? []
    expect(recentRuns.find((run) => run.run_id === 'active-history')).toMatchObject({ status: 'starting', cost: null, liveCost: 2.5 })
    expect(recentRuns.find((run) => run.run_id === 'failed-history')).toMatchObject({ status: 'failed', result: 'failure', cost: 3.5 })
    expect(recentRuns.find((run) => run.run_id === 'killed-history')).toMatchObject({ status: 'killed', result: 'failure', cost: 4.5 })
    expect(recentRuns.find((run) => run.run_id === 'failed-history')).not.toHaveProperty('liveCost')
    expect(recentRuns.find((run) => run.run_id === 'killed-history')).not.toHaveProperty('liveCost')
  })

  it('includes normalized fallback costs for failed/killed recent runs when sessions are unusable', async () => {
    const runRoot = process.env.AGENT_TEAMS_DIR!
    const manifest = (runId: string, teamState: 'failed' | 'killed', totalCost: number) => ({
      charter: 'duplicate', kind: 'team', run_id: runId, task: runId,
      workDir: '/tmp', started: '2026-07-11T00:00:00Z', completed: null,
      outcome: 'error', team_state: teamState, usage: { total_cost: totalCost, per_agent: [] },
    })
    writeManifest(runRoot, 'duplicate', 'fallback-missing', manifest('fallback-missing', 'failed', 6), false)
    writeManifest(runRoot, 'duplicate', 'fallback-malformed', manifest('fallback-malformed', 'killed', 7), false)
    writeSession(runRoot, 'duplicate', 'fallback-malformed', [{ cname: 'worker', agent: 'worker', session_file: 'worker.jsonl' }], { 'worker.jsonl': '{bad-json' })
    writeManifest(runRoot, 'duplicate', 'fallback-unsafe', manifest('fallback-unsafe', 'failed', 0), false)
    writeSession(runRoot, 'duplicate', 'fallback-unsafe', [{ cname: 'worker', agent: 'worker', session_file: '../outside.jsonl' }], {})
    const { getCharter } = await data()
    const detail = getCharter('duplicate') as { recentRuns?: Array<Record<string, unknown>> }
    const recentRuns = detail.recentRuns ?? []
    expect(recentRuns.find((run) => run.run_id === 'fallback-missing')).toMatchObject({ status: 'failed', cost: 6 })
    expect(recentRuns.find((run) => run.run_id === 'fallback-malformed')).toMatchObject({ status: 'killed', cost: 7 })
    expect(recentRuns.find((run) => run.run_id === 'fallback-unsafe')).toMatchObject({ status: 'failed', cost: 0 })
    for (const runId of ['fallback-missing', 'fallback-malformed', 'fallback-unsafe'])
      expect(recentRuns.find((run) => run.run_id === runId)).not.toHaveProperty('liveCost')
  })

  it('skips malformed charter files and supports task-derived descriptions and optional fields', async () => {
    fs.writeFileSync(path.join(hangar, 'charters/broken.yaml'), ': not: valid: yaml')
    fs.writeFileSync(path.join(hangar, 'charters/task-description.yml'), 'task: this is a task description\nmembers:\n  - name: named.md\n    role: coordinator\n    count: 2\n    model: model-x\n')
    const { getCharter, listCharters } = await data()
    expect(getCharter('broken')).toBeNull()
    expect(getCharter('task-description')).toMatchObject({ description: 'this is a task description', members: [{ agent: 'named', role: 'coordinator', count: 2, model: 'model-x' }] })
    expect(listItems(listCharters()).some((item) => item.name === 'broken')).toBe(false)
  })

  it('returns safe nulls for unknown charter and unsafe agent names', async () => {
    const { getCharter, getAgent, getCharterSources, getAgentSources } = await data()
    expect(getCharter('missing')).toBeNull()
    expect(getAgent('../escape')).toBeNull()
    expect(getCharterSources().length).toBeGreaterThan(0)
    expect(getAgentSources().length).toBeGreaterThan(0)
  })

  it('handles missing source directories, invalid filenames, symlinks, and malformed agent frontmatter', async () => {
    const badDir = path.join(root, 'bad-catalog')
    fs.mkdirSync(path.join(badDir, 'charters'), { recursive: true })
    fs.mkdirSync(path.join(badDir, 'agents'), { recursive: true })
    fs.writeFileSync(path.join(badDir, 'charters/ignore.txt'), 'ignore')
    fs.writeFileSync(path.join(badDir, 'charters/backup.bak.yaml'), 'kind: team')
    fs.writeFileSync(path.join(badDir, 'charters/broken.yaml'), ': [broken')
    fs.symlinkSync(path.join(root, 'missing.yaml'), path.join(badDir, 'charters/link.yaml'))
    process.env.HANGAR_DIR = badDir
    process.env.CHARTERS_DIR = path.join(root, 'missing-charters')
    process.env.AGENTS_DIR = badDir
    const { collectCharterSourceRecords, listAgents, getCharter, getCharterSources, getAgentSources } = await data()
    expect(getCharterSources()).toHaveLength(1)
    expect(getAgentSources()).toHaveLength(2)
    expect(collectCharterSourceRecords()).toEqual([])
    fs.writeFileSync(path.join(badDir, 'charters/blank.yaml'), 'kind: team\ndescription: ""\ntask: ""\nmembers:\n  - agent: ""\n    cname: ""\n    model: ""\n    system_prompt: ""\n')
    fs.writeFileSync(path.join(badDir, 'agents/odd.md'), '---\ndescription: [broken\n---\n# fallback')
    expect(listAgents()).toEqual(expect.any(Array))
    expect(getCharter('blank')).toMatchObject({ name: 'blank', kind: 'team' })
    process.env.CHARTERS_DIR = path.join(badDir, 'charters')
    expect(getCharterSources()).toHaveLength(1)
    delete process.env.HANGAR_DIR
    process.env.CHARTERS_DIR = path.join(root, 'missing-charters')
    delete process.env.AGENTS_DIR
    expect(getCharterSources()).toEqual([])
    expect(getAgentSources()).toEqual([])
  })

  it('returns undefined success rate for a charter with no eligible runs', async () => {
    fs.writeFileSync(path.join(hangar, 'charters/no-runs.yaml'), 'kind: team\nmembers: []\n')
    const { listCharters } = await data()
    const item = listItems(listCharters()).find((entry) => entry.name === 'no-runs')
    expect(item).toMatchObject({ name: 'no-runs', runCount: 0 })
    expect(item?.successRate).toBeUndefined()
  })
})
