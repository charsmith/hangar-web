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

  it('ignores malformed, backup, and symlink charter entries while retaining valid YAML', async () => {
    fs.writeFileSync(path.join(hangar, 'charters/broken.yaml'), '[not: valid: yaml')
    fs.writeFileSync(path.join(hangar, 'charters/ignored.bak.yaml'), 'kind: team\n')
    fs.writeFileSync(path.join(hangar, 'charters/invalid-name!.yaml'), 'kind: team\n')
    fs.symlinkSync(path.join(hangar, 'charters/team-only.yaml'), path.join(hangar, 'charters/link.yaml'))
    const { collectCharterSourceRecords } = await data()
    const names = collectCharterSourceRecords().map((record) => record.name)
    expect(names).toContain('team-only')
    expect(names).not.toContain('broken')
    expect(names).not.toContain('ignored.bak')
    expect(names).not.toContain('link')
  })

  it('normalizes chain and team members with missing or non-string metadata', async () => {
    fs.writeFileSync(path.join(hangar, 'charters/edge-chain.yaml'), [
      'kind: chain',
      'members:',
      '  - agent: writer.md',
      '    cname: "  "',
      '    model: 42',
      '  - invalid',
      '  - name: ""',
    ].join('\n'))
    fs.writeFileSync(path.join(hangar, 'charters/edge-team.yaml'), [
      'kind: team',
      'members:',
      '  - agent: worker.md',
      '    role: coordinator',
      '    count: 2',
      '  - name: helper',
      '    role: unknown',
      '    count: many',
    ].join('\n'))
    const { getCharter } = await data()
    const chain = getCharter('edge-chain') as Record<string, unknown>
    expect(chain.kind).toBe('chain')
    expect(chain.steps).toEqual([{ agent: 'writer' }, { agent: null }])
    expect((getCharter('edge-team') as Record<string, unknown>).members).toEqual([
      { agent: 'worker', role: 'coordinator', count: 2 },
      { agent: 'helper', role: 'specialist' },
    ])
  })

  it('returns safe empty results for unavailable catalog directories and missing records', async () => {
    process.env.HANGAR_DIR = path.join(root, 'missing-hangar')
    process.env.CHARTERS_DIR = path.join(root, 'missing-charters')
    process.env.AGENTS_DIR = path.join(root, 'missing-agents')
    const { getCharter, getAgent, listCharters, listAgents } = await data()
    expect(getCharter('missing')).toBeNull()
    expect(getAgent('missing')).toBeNull()
    expect(listCharters()).toEqual([])
    expect(listAgents()).toEqual([])
  })

  it('reads agent descriptions from content and tolerates malformed frontmatter', async () => {
    fs.writeFileSync(path.join(hangar, 'agents/content-only.md'), '# Heading\n\nUseful content description\n')
    fs.writeFileSync(path.join(hangar, 'agents/malformed.md'), '---\n:bad: [frontmatter\n---\nFallback body')
    const { getAgent } = await data()
    expect(getAgent('content-only')).toMatchObject({ description: 'Useful content description' })
    expect(getAgent('malformed')).toMatchObject({ name: 'malformed' })
    expect(getAgent('../malformed')).toBeNull()
  })

  it('returns null when historical git lookup fails after resolving the charter', async () => {
    initGitRepo(hangar)
    git.execFileSync.mockImplementation(() => { throw new Error('git unavailable') })
    const { getCharterAtCommit } = await data()
    expect(getCharterAtCommit('duplicate', 'HEAD')).toBeNull()
  })
})
