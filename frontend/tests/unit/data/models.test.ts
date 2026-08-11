import fs from 'fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir, writeManifest } from '../test-fs'

// getModelStats lives at @/lib/data/models — not yet implemented.
// All tests here are expected to FAIL until the implementation is written.

vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string

beforeEach(() => {
  vi.resetModules()
  root = tempDir()
  process.env.AGENT_TEAMS_DIR = root
})

afterEach(() => {
  process.env = { ...originalEnv }
  fs.rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

async function data() {
  return import('@/lib/data/models') as Promise<{
    getModelStats: (window?: 7 | 14 | 30) => {
      models: {
        model: string
        cost: number
        inputTokens: number
        outputTokens: number
        cacheReadTokens: number
        cacheWriteTokens: number
        totalTokens: number
        turns: number
        runs: number
      }[]
      costByDay: {
        date: string
        costs: { model: string; cost: number }[]
      }[]
    }
  }>
}

// ─── Helper: current dates for window tests ──────────────────────────────────

function daysAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString()
}

// ─── Empty / zero states ──────────────────────────────────────────────────────

describe('empty and zero states', () => {
  it('returns empty models[] and exactly 14-entry costByDay when no run directories exist', async () => {
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models).toEqual([])
    expect(result.costByDay).toHaveLength(14)
  })

  it('returns 14 zero-filled costByDay entries (costs: []) when all runs are older than 14 days', async () => {
    // Run that is 20 days old — outside both the 30-day models[] window and 14-day costByDay window
    writeManifest(root, 'old-charter', 'run-old', {
      charter: 'old-charter',
      kind: 'team',
      run_id: 'run-old',
      task: 'old task',
      workDir: '/tmp',
      started: daysAgo(20),
      completed: daysAgo(20),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 5,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-opus-4-8',
            usage: { cost: 5, turns: 1, input: 100, output: 200, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    for (const day of result.costByDay) {
      expect(day.costs).toEqual([])
    }
    expect(result.costByDay).toHaveLength(14)
  })
})

// ─── Team run — per_agent "usage" nested object ───────────────────────────────

describe('team run per_agent with nested "usage" object', () => {
  it('uses safe fallbacks when nested usage fields and legacy top-level fields are absent', async () => {
    writeManifest(root, 'charter-a', 'run-fallbacks', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-fallbacks',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        per_agent: [
          { agent: 'nested-missing', model: 'claude-sonnet-4-6', input: 8, output: 9, usage: { cost: 2 } },
          { agent: 'legacy-missing', model: 'claude-opus-4-8', usage: {} },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models.find((entry) => entry.model === 'Sonnet 4.6')).toMatchObject({ turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 2 })
    expect(result.models.find((entry) => entry.model === 'Opus 4')).toMatchObject({ turns: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: 0 })
  })

  it('aggregates cost from team run per_agent entry with nested "usage" object', async () => {
    writeManifest(root, 'charter-a', 'run-1', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-1',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 3.5,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 3.5, turns: 2, input: 500, output: 300, cacheRead: 50, cacheWrite: 10 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.cost).toBeCloseTo(3.5)
  })

  it('aggregates input/output/cacheRead/cacheWrite tokens from nested usage object', async () => {
    writeManifest(root, 'charter-a', 'run-tokens', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-tokens',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 1, turns: 1, input: 400, output: 200, cacheRead: 60, cacheWrite: 20 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.inputTokens).toBe(400)
    expect(entry!.outputTokens).toBe(200)
    expect(entry!.cacheReadTokens).toBe(60)
    expect(entry!.cacheWriteTokens).toBe(20)
  })

  it('accumulates turns from nested.turns for a team run agent', async () => {
    writeManifest(root, 'charter-a', 'run-turns', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-turns',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 2, turns: 7, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.turns).toBe(7)
  })

  it('two agents, same model, N+M turns → N+M total in model entry', async () => {
    writeManifest(root, 'charter-a', 'run-two-agents', {
      charter: 'charter-a',
      kind: 'team',
      run_id: 'run-two-agents',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 5,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 2, turns: 3, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
          {
            agent: 'reviewer',
            model: 'claude-sonnet-4-6',
            usage: { cost: 3, turns: 5, input: 200, output: 150, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.turns).toBe(8) // 3 + 5
  })
})

// ─── Team run — "session_usage" outer field name ─────────────────────────────

describe('team run per_agent with "session_usage" outer field', () => {
  it('aggregates cost/tokens from per_agent entry where outer key is "session_usage" not "usage"', async () => {
    writeManifest(root, 'charter-b', 'run-session-usage', {
      charter: 'charter-b',
      kind: 'team',
      run_id: 'run-session-usage',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 4,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-opus-4-8',
            session_usage: {
              cost: 4,
              turns: 6,
              input: 800,
              output: 400,
              cacheRead: 100,
              cacheWrite: 50,
            },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Opus 4')
    expect(entry).toBeDefined()
    expect(entry!.cost).toBeCloseTo(4)
    expect(entry!.inputTokens).toBe(800)
    expect(entry!.outputTokens).toBe(400)
  })

  it('reads cacheRead correctly from camelCase "cacheRead" field inside session_usage object', async () => {
    writeManifest(root, 'charter-b', 'run-cache-read', {
      charter: 'charter-b',
      kind: 'team',
      run_id: 'run-cache-read',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1.5,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-haiku-4-5',
            session_usage: {
              cost: 1.5,
              turns: 2,
              input: 300,
              output: 150,
              cacheRead: 75,
              cacheWrite: 25,
            },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Haiku 4.5')
    expect(entry).toBeDefined()
    expect(entry!.cacheReadTokens).toBe(75)
  })
})

// ─── Legacy flat fields ───────────────────────────────────────────────────────

describe('legacy flat fields on AgentUsage', () => {
  it('falls back to legacy flat cost/turns fields on AgentUsage when no nested object present', async () => {
    writeManifest(root, 'charter-c', 'run-legacy-flat', {
      charter: 'charter-c',
      kind: 'team',
      run_id: 'run-legacy-flat',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2.2,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            // No "usage" or "session_usage" key — legacy flat fields
            cost: 2.2,
            turns: 4,
            input: 0,
            output: 0,
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.cost).toBeCloseTo(2.2)
    expect(entry!.turns).toBe(4)
  })
})

// ─── Chain runs ───────────────────────────────────────────────────────────────

describe('chain runs', () => {
  it('aggregates cost from a chain run step (inputTokens/outputTokens/turns remain 0)', async () => {
    writeManifest(root, 'charter-d', 'run-chain', {
      charter: 'charter-d',
      kind: 'chain',
      run_id: 'run-chain',
      task: 'task',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      cost: 1.8,
      steps: [
        { step: 1, agent: 'writer', model: 'claude-sonnet-4-6', status: 'done', cost: 1.8 },
      ],
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.cost).toBeCloseTo(1.8)
    expect(entry!.inputTokens).toBe(0)
    expect(entry!.outputTokens).toBe(0)
    expect(entry!.turns).toBe(0)
  })

  it('skips chain steps where model is null', async () => {
    writeManifest(root, 'charter-d', 'run-chain-null-model', {
      charter: 'charter-d',
      kind: 'chain',
      run_id: 'run-chain-null-model',
      task: 'task',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      cost: 2,
      steps: [
        { step: 1, agent: 'writer', model: null, status: 'done', cost: 2 },
      ],
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // Nothing should be aggregated for a null model step
    expect(result.models).toHaveLength(0)
  })

  it('skips chain steps where cost is null', async () => {
    writeManifest(root, 'charter-d', 'run-chain-null-cost', {
      charter: 'charter-d',
      kind: 'chain',
      run_id: 'run-chain-null-cost',
      task: 'task',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      cost: null,
      steps: [
        { step: 1, agent: 'writer', model: 'claude-sonnet-4-6', status: 'done', cost: null },
      ],
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // Null cost step should be skipped — nothing contributed
    expect(result.models).toHaveLength(0)
  })
})

// ─── Skip guards ──────────────────────────────────────────────────────────────

describe('skip guards for missing model field', () => {
  it('skips per_agent entries where model field is absent (undefined)', async () => {
    writeManifest(root, 'charter-e', 'run-no-model-key', {
      charter: 'charter-e',
      kind: 'team',
      run_id: 'run-no-model-key',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            // model key is absent
            usage: { cost: 1, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models).toHaveLength(0)
  })

  it('skips per_agent entries where model field is null', async () => {
    writeManifest(root, 'charter-e', 'run-null-model', {
      charter: 'charter-e',
      kind: 'team',
      run_id: 'run-null-model',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            model: null,
            usage: { cost: 1, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models).toHaveLength(0)
  })

  it('skips per_agent entries where model field is empty string', async () => {
    writeManifest(root, 'charter-e', 'run-empty-model', {
      charter: 'charter-e',
      kind: 'team',
      run_id: 'run-empty-model',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            model: '',
            usage: { cost: 1, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models).toHaveLength(0)
  })
})

// ─── Normalization ────────────────────────────────────────────────────────────

describe('model name normalization', () => {
  it('normalizes "anthropic/claude-sonnet-4-6" to "Sonnet 4.6" before aggregating (no separate raw-slug entry)', async () => {
    writeManifest(root, 'charter-f', 'run-prefixed', {
      charter: 'charter-f',
      kind: 'team',
      run_id: 'run-prefixed',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2,
        per_agent: [
          {
            agent: 'coder',
            model: 'anthropic/claude-sonnet-4-6',
            usage: { cost: 2, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // Must appear as "Sonnet 4.6", not as the raw slug
    expect(result.models.some((m) => m.model === 'Sonnet 4.6')).toBe(true)
    expect(result.models.some((m) => m.model === 'anthropic/claude-sonnet-4-6')).toBe(false)
  })

  it('two agents with different raw slugs that normalize to same display name are merged into one bucket', async () => {
    writeManifest(root, 'charter-f', 'run-merge-slugs', {
      charter: 'charter-f',
      kind: 'team',
      run_id: 'run-merge-slugs',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 3,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 1.5, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
          {
            agent: 'reviewer',
            model: 'anthropic/claude-sonnet-4-6',
            usage: { cost: 1.5, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const sonnetEntries = result.models.filter((m) => m.model === 'Sonnet 4.6')
    expect(sonnetEntries).toHaveLength(1)
    expect(sonnetEntries[0].cost).toBeCloseTo(3)
  })
})

// ─── Aggregation correctness ──────────────────────────────────────────────────

describe('aggregation correctness', () => {
  it('two agents using same model in one run → single aggregated entry, not two', async () => {
    writeManifest(root, 'charter-g', 'run-single-entry', {
      charter: 'charter-g',
      kind: 'team',
      run_id: 'run-single-entry',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 4,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-opus-4-8',
            usage: { cost: 2, turns: 2, input: 200, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
          {
            agent: 'reviewer',
            model: 'claude-opus-4-8',
            usage: { cost: 2, turns: 3, input: 250, output: 120, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const opusEntries = result.models.filter((m) => m.model === 'Opus 4')
    expect(opusEntries).toHaveLength(1)
    expect(opusEntries[0].cost).toBeCloseTo(4)
  })

  it('same model across two separate runs → accumulated cost and tokens', async () => {
    writeManifest(root, 'charter-g', 'run-acc-1', {
      charter: 'charter-g',
      kind: 'team',
      run_id: 'run-acc-1',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(2),
      completed: daysAgo(2),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-haiku-4-5',
            usage: { cost: 1, turns: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    writeManifest(root, 'charter-g', 'run-acc-2', {
      charter: 'charter-g',
      kind: 'team',
      run_id: 'run-acc-2',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-haiku-4-5',
            usage: { cost: 2, turns: 3, input: 200, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Haiku 4.5')
    expect(entry).toBeDefined()
    expect(entry!.cost).toBeCloseTo(3)
    expect(entry!.inputTokens).toBe(300)
    expect(entry!.outputTokens).toBe(150)
  })

  it('runs count: two agents same model same run → runs: 1', async () => {
    writeManifest(root, 'charter-h', 'run-count-same-run', {
      charter: 'charter-h',
      kind: 'team',
      run_id: 'run-count-same-run',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 1, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
          {
            agent: 'reviewer',
            model: 'claude-sonnet-4-6',
            usage: { cost: 1, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.runs).toBe(1)
  })

  it('runs count: same model in three distinct runs → runs: 3', async () => {
    for (let i = 1; i <= 3; i++) {
      writeManifest(root, 'charter-h', `run-distinct-${i}`, {
        charter: 'charter-h',
        kind: 'team',
        run_id: `run-distinct-${i}`,
        task: 'task',
        workDir: '/tmp',
        started: daysAgo(i),
        completed: daysAgo(i),
        outcome: 'success',
        team_state: 'completed',
        members: [],
        usage: {
          total_cost: 1,
          per_agent: [
            {
              agent: 'coder',
              model: 'claude-haiku-4-5',
              usage: { cost: 1, turns: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0 },
            },
          ],
        },
      })
    }
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Haiku 4.5')
    expect(entry).toBeDefined()
    expect(entry!.runs).toBe(3)
  })
})

// ─── Window filtering ─────────────────────────────────────────────────────────

describe('window filtering', () => {
  it('run started before 30-day cutoff is excluded from models[]', async () => {
    writeManifest(root, 'charter-i', 'run-old-30', {
      charter: 'charter-i',
      kind: 'team',
      run_id: 'run-old-30',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(31),
      completed: daysAgo(31),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 5,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-opus-4-8',
            usage: { cost: 5, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models).toHaveLength(0)
  })

  it('run started before 30-day cutoff but within 14 days still appears in costByDay', async () => {
    // 10 days ago — within 14-day window, but test that costByDay captures it
    writeManifest(root, 'charter-i', 'run-14-window', {
      charter: 'charter-i',
      kind: 'team',
      run_id: 'run-14-window',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(10),
      completed: daysAgo(10),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 3,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-haiku-4-5',
            usage: { cost: 3, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // Appears in costByDay for that day
    const daysWithCosts = result.costByDay.filter((d) => d.costs.length > 0)
    expect(daysWithCosts.length).toBeGreaterThan(0)
  })

  it('run within both 30-day and 14-day windows → contributes to both models[] and costByDay', async () => {
    writeManifest(root, 'charter-i', 'run-in-both', {
      charter: 'charter-i',
      kind: 'team',
      run_id: 'run-in-both',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(5),
      completed: daysAgo(5),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 2, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // models[] has an entry
    expect(result.models.some((m) => m.model === 'Sonnet 4.6')).toBe(true)
    // costByDay has a cost entry for that day
    const daysWithCosts = result.costByDay.filter((d) => d.costs.length > 0)
    expect(daysWithCosts.length).toBeGreaterThan(0)
  })
})

// ─── models[] shape ───────────────────────────────────────────────────────────

describe('models[] shape', () => {
  it('models[] is sorted by cost descending', async () => {
    // Write two runs with different models and costs
    writeManifest(root, 'charter-j', 'run-cheap', {
      charter: 'charter-j',
      kind: 'team',
      run_id: 'run-cheap',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-haiku-4-5',
            usage: { cost: 1, turns: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    writeManifest(root, 'charter-j', 'run-expensive', {
      charter: 'charter-j',
      kind: 'team',
      run_id: 'run-expensive',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 10,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-opus-4-8',
            usage: { cost: 10, turns: 1, input: 1000, output: 500, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.models.length).toBeGreaterThanOrEqual(2)
    expect(result.models[0].cost).toBeGreaterThanOrEqual(result.models[1].cost)
  })

  it('totalTokens equals inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens', async () => {
    writeManifest(root, 'charter-j', 'run-total-tokens', {
      charter: 'charter-j',
      kind: 'team',
      run_id: 'run-total-tokens',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(1),
      completed: daysAgo(1),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 3,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 3, turns: 2, input: 400, output: 200, cacheRead: 80, cacheWrite: 30 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const entry = result.models.find((m) => m.model === 'Sonnet 4.6')
    expect(entry).toBeDefined()
    expect(entry!.totalTokens).toBe(
      entry!.inputTokens + entry!.outputTokens + entry!.cacheReadTokens + entry!.cacheWriteTokens
    )
  })
})

// ─── costByDay shape ──────────────────────────────────────────────────────────

describe('costByDay shape', () => {
  it('costByDay always has exactly 14 entries regardless of run count', async () => {
    for (let i = 0; i < 5; i++) {
      writeManifest(root, 'charter-k', `run-day-${i}`, {
        charter: 'charter-k',
        kind: 'team',
        run_id: `run-day-${i}`,
        task: 'task',
        workDir: '/tmp',
        started: daysAgo(i),
        completed: daysAgo(i),
        outcome: 'success',
        team_state: 'completed',
        members: [],
        usage: {
          total_cost: 1,
          per_agent: [
            {
              agent: 'coder',
              model: 'claude-sonnet-4-6',
              usage: { cost: 1, turns: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0 },
            },
          ],
        },
      })
    }
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.costByDay).toHaveLength(14)
  })

  it('costByDay entry for a day with no runs has costs: []', async () => {
    // Write a run on day 0 only; all other days should have empty costs
    writeManifest(root, 'charter-k', 'run-today', {
      charter: 'charter-k',
      kind: 'team',
      run_id: 'run-today',
      task: 'task',
      workDir: '/tmp',
      started: daysAgo(0),
      completed: daysAgo(0),
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 1,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 1, turns: 1, input: 100, output: 50, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // At least some days (older ones) should have no costs
    const emptyDays = result.costByDay.filter((d) => d.costs.length === 0)
    expect(emptyDays.length).toBeGreaterThan(0)
  })

  it('costByDay accumulates team agent cost and chain step cost for the same day into the same model entry', async () => {
    const todayIso = daysAgo(0)
    // Team run
    writeManifest(root, 'charter-l', 'run-team-today', {
      charter: 'charter-l',
      kind: 'team',
      run_id: 'run-team-today',
      task: 'task',
      workDir: '/tmp',
      started: todayIso,
      completed: todayIso,
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 2,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 2, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    // Chain run on same day same model
    writeManifest(root, 'charter-l', 'run-chain-today', {
      charter: 'charter-l',
      kind: 'chain',
      run_id: 'run-chain-today',
      task: 'task',
      started: todayIso,
      completed: todayIso,
      outcome: 'success',
      cost: 1.5,
      steps: [
        { step: 1, agent: 'writer', model: 'claude-sonnet-4-6', status: 'done', cost: 1.5 },
      ],
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    // Find today's entry in costByDay
    const today = new Date()
    const todayStr = today.toISOString().slice(0, 10)
    const todayEntry = result.costByDay.find((d) => d.date === todayStr)
    expect(todayEntry).toBeDefined()
    const sonnetCost = todayEntry!.costs.find((c) => c.model === 'Sonnet 4.6')
    expect(sonnetCost).toBeDefined()
    expect(sonnetCost!.cost).toBeCloseTo(3.5) // 2 + 1.5
  })

  it('costByDay sums multiple models\' costs for the same day into separate model cost entries', async () => {
    const todayIso = daysAgo(0)
    writeManifest(root, 'charter-m', 'run-multi-models', {
      charter: 'charter-m',
      kind: 'team',
      run_id: 'run-multi-models',
      task: 'task',
      workDir: '/tmp',
      started: todayIso,
      completed: todayIso,
      outcome: 'success',
      team_state: 'completed',
      members: [],
      usage: {
        total_cost: 5,
        per_agent: [
          {
            agent: 'coder',
            model: 'claude-sonnet-4-6',
            usage: { cost: 2, turns: 1, input: 100, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
          {
            agent: 'reviewer',
            model: 'claude-haiku-4-5',
            usage: { cost: 3, turns: 1, input: 200, output: 100, cacheRead: 0, cacheWrite: 0 },
          },
        ],
      },
    })
    const { getModelStats } = await data()
    const result = getModelStats()
    const todayStr = new Date().toISOString().slice(0, 10)
    const todayEntry = result.costByDay.find((d) => d.date === todayStr)
    expect(todayEntry).toBeDefined()
    // Should have two separate entries (Sonnet and Haiku)
    expect(todayEntry!.costs.length).toBeGreaterThanOrEqual(2)
    const hasSonnet = todayEntry!.costs.some((c) => c.model === 'Sonnet 4.6' && c.cost > 0)
    const hasHaiku = todayEntry!.costs.some((c) => c.model === 'Haiku 4.5' && c.cost > 0)
    expect(hasSonnet).toBe(true)
    expect(hasHaiku).toBe(true)
  })
})

describe('All Time model statistics', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-20T12:00:00.000Z'))
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(root, { recursive: true })
  })

  afterEach(() => vi.useRealTimers())

  function allTimeModelRun(id: string, started: string, cost: number, model = 'claude-sonnet-4-6', perAgent = true) {
    writeManifest(root, 'all-models', id, {
      charter: 'all-models', kind: 'team', run_id: id, task: id, started,
      completed: started, outcome: 'success', team_state: 'completed', members: [],
      usage: {
        total_cost: cost,
        per_agent: perAgent ? [{ agent: 'coder', model, usage: { cost, turns: 1, input: 10, output: 20, cacheRead: 0, cacheWrite: 0 } }] : [],
      },
    })
  }

  it('includes old and recent model usage in All Time aggregate totals', async () => {
    allTimeModelRun('old', '2026-01-01T00:00:00.000Z', 7)
    allTimeModelRun('recent', '2026-07-19T00:00:00.000Z', 5)
    const { getModelStats } = await data()
    const result = getModelStats('all' as never)
    expect(result.models.reduce((sum, model) => sum + model.cost, 0)).toBe(12)
    expect(result.models.find((model) => model.model === 'Sonnet 4.6')?.runs).toBe(2)
  })

  it('uses the oldest valid run, including a model-less run, for leading All Time cost rows', async () => {
    allTimeModelRun('old-model-less', '2026-07-17T23:30:00-04:00', 0, 'claude-sonnet-4-6', false)
    allTimeModelRun('new-model', '2026-07-20T01:00:00.000Z', 3)
    const { getModelStats } = await data()
    const result = getModelStats('all' as never)
    expect(result.costByDay.map((entry) => entry.date)).toEqual(['2026-07-18', '2026-07-19', '2026-07-20'])
    expect(result.costByDay[0].costs).toEqual([])
    expect(result.costByDay[1].costs).toEqual([])
    expect(result.costByDay[2].costs).toEqual([{ model: 'Sonnet 4.6', cost: 3 }])
  })

  it('excludes malformed, timezone-less, invalid, future, and exact-now model records', async () => {
    allTimeModelRun('valid', '2026-07-19T00:00:00.000Z', 3)
    for (const [id, started] of [
      ['space', '2026-07-19 00:00:00Z'],
      ['timezone-less', '2026-07-19T00:00:00'],
      ['invalid', '2026-02-30T00:00:00.000Z'],
      ['future', '2026-07-21T00:00:00.000Z'],
      ['exact-now', '2026-07-20T12:00:00.000Z'],
    ]) allTimeModelRun(id, started, 99)
    const { getModelStats } = await data()
    const result = getModelStats('all' as never)
    expect(result.models.reduce((sum, model) => sum + model.cost, 0)).toBe(3)
    expect(result.costByDay).toHaveLength(2)
  })

  it('returns empty models and costByDay for invalid or future-only All Time records', async () => {
    allTimeModelRun('invalid', '2026-02-30T00:00:00.000Z', 5)
    allTimeModelRun('future', '2026-07-21T00:00:00.000Z', 5)
    const { getModelStats } = await data()
    expect(getModelStats('all' as never)).toEqual({ models: [], costByDay: [] })
  })

  it('keeps ancient model totals while capping All Time daily rows at 3660', async () => {
    allTimeModelRun('ancient', '1900-01-01T00:00:00.000Z', 11)
    const { getModelStats } = await data()
    const result = getModelStats('all' as never)
    expect(result.models.reduce((sum, model) => sum + model.cost, 0)).toBe(11)
    expect(result.costByDay).toHaveLength(3660)
    expect(result.costByDay[0].costs).toEqual([{ model: 'Sonnet 4.6', cost: 11 }])
  })
})

// Explicit selected-window model projections and zero-cost preservation.
describe('selected model windows and zero-cost rows', () => {
  function modelRun(id: string, started: string, cost: number | null, model = 'claude-sonnet-4-6') {
    writeManifest(root, 'models-window', id, {
      charter: 'models-window', kind: 'team', run_id: id, task: id, started,
      completed: started, outcome: 'success', team_state: 'completed', members: [],
      usage: { total_cost: cost ?? 0, per_agent: [{ agent: 'coder', model, usage: { cost: cost ?? 0, turns: 1, input: 10, output: 20, cacheRead: 0, cacheWrite: 0 } }] },
    })
  }

  it('omitted getModelStats returns fourteen model-day rows and excludes twenty-day-old totals', async () => {
    modelRun('recent', daysAgo(2), 2)
    modelRun('old', daysAgo(20), 9)
    const { getModelStats } = await data()
    const result = getModelStats()
    expect(result.costByDay).toHaveLength(14)
    expect(result.models.find((model) => model.runs > 0)?.cost).toBe(2)
  })

  it('explicit thirty-day stats include twenty-day records but exclude exact thirty-calendar-day boundary', async () => {
    modelRun('inside', daysAgo(20), 2)
    modelRun('boundary', daysAgo(30), 7)
    modelRun('outside', daysAgo(31), 11)
    const { getModelStats } = await data()
    const result = getModelStats(30)
    expect(result.costByDay).toHaveLength(30)
    expect(result.models.reduce((sum, model) => sum + model.cost, 0)).toBe(2)
  })

  it.each([7, 14, 30] as const)('returns exactly %s ascending zero-filled model-day rows', async (days) => {
    const { getModelStats } = await data()
    const result = getModelStats(days)
    expect(result.costByDay).toHaveLength(days)
    expect(result.costByDay.map((entry) => entry.date)).toEqual([...result.costByDay.map((entry) => entry.date)].sort())
  })

  it('includes exact UTC start boundary and excludes exact now, future, invalid, and offset mis-bucketed records', async () => {
    const now = new Date()
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
    modelRun('boundary', new Date(midnight - 6 * 86400000).toISOString(), 1)
    modelRun('future', new Date(Date.now() + 86400000).toISOString(), 9)
    modelRun('invalid', 'invalid', 8)
    // Preserve a one-hour-old instant while expressing it with a -04:00 offset.
    modelRun('offset', new Date(Date.now() - 5 * 3600000).toISOString().replace('Z', '-04:00'), 3)
    const { getModelStats } = await data()
    const result = getModelStats(7)
    expect(result.models.reduce((sum, model) => sum + model.cost, 0)).toBe(4)
    expect(result.costByDay).toHaveLength(7)
  })

  it('preserves a nonempty zero-cost model row with zero share-compatible totals and no daily cost', async () => {
    modelRun('free', daysAgo(1), 0, 'claude-haiku-4-5')
    const { getModelStats } = await data()
    const result = getModelStats(7)
    expect(result.models).toEqual(expect.arrayContaining([expect.objectContaining({ cost: 0, runs: 1 })]))
    expect(result.costByDay.every((day) => day.costs.every((entry) => entry.cost !== 0))).toBe(true)
  })

  it('returns empty models with the requested number of rows when the selected window has no runs', async () => {
    modelRun('old', daysAgo(40), 5)
    const { getModelStats } = await data()
    for (const days of [7, 14, 30] as const) {
      const result = getModelStats(days)
      expect(result.models).toEqual([])
      expect(result.costByDay).toHaveLength(days)
    }
  })
})
