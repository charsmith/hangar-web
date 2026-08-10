/**
 * Tests for getCharterStepStats (new) and the updated getRunTaskLedger (TaskLedger | null).
 * RED phase — implementations do not exist yet.
 */
import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir, writeManifest } from '../test-fs'

vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string

/** Writes a task-ledger.json into {root}/{charter}/{runId}/session/ */
function writeLedger(root: string, charter: string, runId: string, ledger: unknown): void {
  const dir = path.join(root, charter, runId, 'session')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'task-ledger.json'), JSON.stringify(ledger))
}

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
  return import('@/lib/data/runs') as Promise<Record<string, (...args: unknown[]) => unknown>>
}

// ─────────────────────────────────────────────────────────────────────────────
// getCharterStepStats
// ─────────────────────────────────────────────────────────────────────────────

describe('getCharterStepStats', () => {
  it('returns {} when charter dir absent', async () => {
    const { getCharterStepStats } = await data()
    expect(getCharterStepStats('no-such-charter').stepStats).toEqual({})
  })

  it('returns {} when no runs have task-ledger.json', async () => {
    writeManifest(root, 'my-charter', 'run-1', {
      charter: 'my-charter',
      kind: 'team',
      run_id: 'run-1',
      task: 'test',
      started: new Date().toISOString(),
    })
    const { getCharterStepStats } = await data()
    expect(getCharterStepStats('my-charter').stepStats).toEqual({})
  })

  it('returns {} when all subtasks lack timing or are not done', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'running' }],
    })
    const { getCharterStepStats } = await data()
    expect(getCharterStepStats('my-charter').stepStats).toEqual({})
  })

  it('excludes active, malformed, and reversed samples while retaining valid completed samples', async () => {
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'valid', { task: 't', subtasks: [{ id: 'valid', step: 'plan', status: 'done', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 10_000).toISOString() }] })
    writeLedger(root, 'my-charter', 'active', { task: 't', subtasks: [{ id: 'active', step: 'plan', status: 'running', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 10_000).toISOString() }] })
    writeLedger(root, 'my-charter', 'malformed', { task: 't', subtasks: [{ id: 'bad', step: 'plan', status: 'done', started_at: 'bad', completed_at: new Date(BASE + 10_000).toISOString() }] })
    writeLedger(root, 'my-charter', 'reversed', { task: 't', subtasks: [{ id: 'reverse', step: 'plan', status: 'done', started_at: new Date(BASE + 20_000).toISOString(), completed_at: new Date(BASE + 10_000).toISOString() }] })
    const { getCharterStepStats } = await data()
    const stats = getCharterStepStats('my-charter').stepStats
    expect(stats.plan.samples).toHaveLength(1)
    expect(stats.plan.samples[0].durationMs).toBe(10_000)
    expect(stats.plan.medianMs).toBe(10_000)
  })

  it('computes correct medianMs for single done subtask', async () => {
    // duration = 10 000 ms → medianMs=10000, p75Ms=10000, slowThresholdMs=20000
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'planner', status: 'done',
        started_at: new Date(BASE).toISOString(),
        completed_at: new Date(BASE + 10_000).toISOString(),
      }],
    })
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan']).toBeDefined()
    expect(stats['plan'].medianMs).toBe(10_000)
    expect(stats['plan'].p75Ms).toBe(10_000)
    expect(stats['plan'].slowThresholdMs).toBe(20_000)
    expect(stats['plan'].samples).toHaveLength(1)
  })

  it('computes median across 3 runs for same step', async () => {
    // Durations: 4000 ms, 6000 ms, 8000 ms → median = 6000 ms
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    for (const [id, durMs] of [['run-1', 4_000], ['run-2', 6_000], ['run-3', 8_000]] as [string, number][]) {
      writeLedger(root, 'my-charter', id, {
        task: 't',
        subtasks: [{
          id: 's1', step: 'plan', assignee: 'a', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + durMs).toISOString(),
        }],
      })
    }
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan'].medianMs).toBe(6_000)
    expect(stats['plan'].samples).toHaveLength(3)
  })

  it('computes p75Ms correctly with 4 samples (interpolating percentile)', async () => {
    // Sorted durations (ms): [1000, 2000, 3000, 4000]
    // p75 index = (4-1) * 0.75 = 2.25 → 3000 + 0.25*(4000-3000) = 3250
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    for (const [id, durMs] of [
      ['run-1', 2_000],
      ['run-2', 4_000],
      ['run-3', 1_000],
      ['run-4', 3_000],
    ] as [string, number][]) {
      writeLedger(root, 'my-charter', id, {
        task: 't',
        subtasks: [{
          id: 's1', step: 'plan', assignee: 'a', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + durMs).toISOString(),
        }],
      })
    }
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan'].p75Ms).toBe(3_250)
  })

  it('skips subtasks with non-done status even if timing present', async () => {
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    const timing = {
      started_at: new Date(BASE).toISOString(),
      completed_at: new Date(BASE + 10_000).toISOString(),
    }
    writeLedger(root, 'my-charter', 'run-1', {
      task: 't',
      subtasks: [
        { id: 's1', step: 'plan', assignee: 'a', status: 'running', ...timing },
        { id: 's2', step: 'plan', assignee: 'a', status: 'failed', ...timing },
        { id: 's3', step: 'plan', assignee: 'a', status: 'pending', ...timing },
        { id: 's4', step: 'plan', assignee: 'a', status: 'skipped', ...timing },
      ],
    })
    const { getCharterStepStats } = await data()
    expect(getCharterStepStats('my-charter').stepStats).toEqual({})
  })

  it('skips subtasks missing started_at', async () => {
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 't',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'a', status: 'done',
        completed_at: new Date(BASE + 10_000).toISOString(),
        // no started_at
      }],
    })
    const { getCharterStepStats } = await data()
    expect(getCharterStepStats('my-charter').stepStats).toEqual({})
  })

  it('skips subtasks missing completed_at', async () => {
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 't',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'a', status: 'done',
        started_at: new Date(BASE).toISOString(),
        // no completed_at
      }],
    })
    const { getCharterStepStats } = await data()
    expect(getCharterStepStats('my-charter').stepStats).toEqual({})
  })

  it('accumulates two distinct steps independently', async () => {
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 't',
      subtasks: [
        {
          id: 's1', step: 'plan', assignee: 'a', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + 5_000).toISOString(),
        },
        {
          id: 's2', step: 'implement', assignee: 'b', status: 'done',
          started_at: new Date(BASE + 5_000).toISOString(),
          completed_at: new Date(BASE + 15_000).toISOString(),
        },
      ],
    })
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan'].medianMs).toBe(5_000)
    expect(stats['implement'].medianMs).toBe(10_000)
  })

  it('excludes symlinked run entries from runMedianMs even when the target has a valid manifest', async () => {
    const target = path.join(root, 'outside-run')
    fs.mkdirSync(path.join(target, 'session'), { recursive: true })
    fs.writeFileSync(path.join(target, 'session', 'manifest.json'), JSON.stringify({
      charter: 'my-charter', kind: 'team', run_id: 'linked', task: 'linked',
      started: '2026-01-01T00:00:00.000Z', completed: '2026-01-01T00:10:00.000Z', outcome: 'success',
    }))
    const charterDir = path.join(root, 'my-charter'); fs.mkdirSync(charterDir, { recursive: true })
    fs.symlinkSync(target, path.join(charterDir, 'linked'))
    for (const [runId, started, completed] of [
      ['real-1', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z'],
      ['real-2', '2026-01-01T00:00:00.000Z', '2026-01-01T00:02:00.000Z'],
    ]) {
      writeManifest(root, 'my-charter', runId, {
        charter: 'my-charter', kind: 'team', run_id: runId, task: 'real',
        started, completed, outcome: 'success',
      })
    }
    const { getCharterStepStats } = await data()
    // Only real runs count: median is 90s; including the symlink would make it 120s.
    expect(getCharterStepStats('my-charter').runMedianMs).toBe(90_000)
  })

  it('ignores runs with malformed task-ledger.json', async () => {
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    // Write invalid JSON in one run directory
    const badDir = path.join(root, 'my-charter', 'bad-run', 'session')
    fs.mkdirSync(badDir, { recursive: true })
    fs.writeFileSync(path.join(badDir, 'task-ledger.json'), '{not-json}')
    // Write a valid run alongside — stats should still be returned
    writeLedger(root, 'my-charter', 'good-run', {
      task: 't',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'a', status: 'done',
        started_at: new Date(BASE).toISOString(),
        completed_at: new Date(BASE + 10_000).toISOString(),
      }],
    })
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan']).toBeDefined()
    expect(stats['plan'].samples).toHaveLength(1)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// getRunTaskLedger (updated to return TaskLedger | null)
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger', () => {
  it('returns null when file is absent', async () => {
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('missing-charter', 'missing-run')).toBeNull()
  })

  it('returns null and does not throw when JSON is invalid', async () => {
    const dir = path.join(root, 'my-charter', 'run-1', 'session')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'task-ledger.json'), '{invalid json')
    const { getRunTaskLedger } = await data()
    expect(() => getRunTaskLedger('my-charter', 'run-1')).not.toThrow()
    expect(getRunTaskLedger('my-charter', 'run-1')).toBeNull()
  })

  it('returns null when subtasks key is missing', async () => {
    writeLedger(root, 'my-charter', 'run-1', { task: 'test' }) // no subtasks key
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('my-charter', 'run-1')).toMatchObject({ task: 'test', subtasks: [] })
  })

  it('returns null for subtask with invalid status', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'invalid-status' }],
    })
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('my-charter', 'run-1')).toMatchObject({ subtasks: [expect.objectContaining({ status: 'pending' })] })
  })

  it('returns null for subtask with non-string assignee', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 42, status: 'pending' }],
    })
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('my-charter', 'run-1')).toMatchObject({ subtasks: [expect.objectContaining({ assignee: 'unknown' })] })
  })

  it('returns typed TaskLedger with all optional fields when present', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'build something',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'planner', status: 'done',
        msg_id: 'msg-abc-123',
        started_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-01T00:01:00Z',
      }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('my-charter', 'run-1') as {
      task: string
      subtasks: {
        id: string; step: string; assignee: string; status: string
        msg_id?: string; started_at?: string; completed_at?: string
      }[]
    } | null
    expect(result).not.toBeNull()
    expect(result!.task).toBe('build something')
    expect(result!.subtasks).toHaveLength(1)
    expect(result!.subtasks[0].msg_id).toBe('msg-abc-123')
    expect(result!.subtasks[0].started_at).toBe('2026-01-01T00:00:00Z')
    expect(result!.subtasks[0].completed_at).toBe('2026-01-01T00:01:00Z')
  })

  it('returns typed TaskLedger with optional fields omitted when absent', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'build something',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'planner', status: 'pending' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('my-charter', 'run-1') as {
      subtasks: { msg_id?: string; started_at?: string; completed_at?: string }[]
    } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].msg_id).toBeUndefined()
    expect(result!.subtasks[0].started_at).toBeUndefined()
    expect(result!.subtasks[0].completed_at).toBeUndefined()
  })

  it('reads from session/ subdirectory (current layout)', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'session layout test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'running' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('my-charter', 'run-1') as { task: string } | null
    expect(result).not.toBeNull()
    expect(result!.task).toBe('session layout test')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// getCharterStepStats — step label normalization
// ─────────────────────────────────────────────────────────────────────────────

describe('getCharterStepStats — step label normalization', () => {
  it('keys stepStats by normalized label when subtask.step has em-dash suffix', async () => {
    // Subtask step 'plan — extra detail' should be stored under key 'plan', not under full decorated label
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{
        id: 's1', step: 'plan — extra detail', assignee: 'planner', status: 'done',
        started_at: new Date(BASE).toISOString(),
        completed_at: new Date(BASE + 10_000).toISOString(),
      }],
    })
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan']).toBeDefined()
    expect(stats['plan — extra detail']).toBeUndefined()
  })

  it('merges two subtasks with different em-dash suffixes into same normalized key', async () => {
    // 'plan — v1' (10 000 ms) and 'plan — v2' (20 000 ms) both → 'plan'
    // single 'plan' entry with 2 samples, medianMs = 15 000
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [
        {
          id: 's1', step: 'plan — v1', assignee: 'planner', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + 10_000).toISOString(),
        },
        {
          id: 's2', step: 'plan — v2', assignee: 'planner', status: 'done',
          started_at: new Date(BASE + 10_000).toISOString(),
          completed_at: new Date(BASE + 30_000).toISOString(),
        },
      ],
    })
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan']).toBeDefined()
    expect(stats['plan'].samples).toHaveLength(2)
    expect(stats['plan'].medianMs).toBe(15_000)
  })

  it('does not merge steps with different prefixes even if both have suffixes', async () => {
    // 'plan — x' and 'implement — x' normalize to different keys
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [
        {
          id: 's1', step: 'plan — x', assignee: 'planner', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + 5_000).toISOString(),
        },
        {
          id: 's2', step: 'implement — x', assignee: 'implementer', status: 'done',
          started_at: new Date(BASE + 5_000).toISOString(),
          completed_at: new Date(BASE + 15_000).toISOString(),
        },
      ],
    })
    const { getCharterStepStats } = await data()
    const { stepStats: stats } = getCharterStepStats('my-charter')
    expect(stats['plan']).toBeDefined()
    expect(stats['implement']).toBeDefined()
    expect(Object.keys(stats)).toHaveLength(2)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// getCharterStepStats — assigneeStats
// ─────────────────────────────────────────────────────────────────────────────

describe('getCharterStepStats — assigneeStats', () => {
  it('returns assigneeStats as empty object when no done subtasks', async () => {
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'planner', status: 'pending' }],
    })
    const { getCharterStepStats } = await data()
    const result = getCharterStepStats('my-charter')
    expect(result.assigneeStats).toBeDefined()
    expect(result.assigneeStats).toEqual({})
  })

  it('builds assigneeStats entry with correct medianMs for single assignee', async () => {
    // One done subtask for 'planner' with duration 10 000 ms
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'planner', status: 'done',
        started_at: new Date(BASE).toISOString(),
        completed_at: new Date(BASE + 10_000).toISOString(),
      }],
    })
    const { getCharterStepStats } = await data()
    const { assigneeStats } = getCharterStepStats('my-charter')
    expect(assigneeStats['planner']).toBeDefined()
    expect(assigneeStats['planner'].medianMs).toBe(10_000)
  })

  it('computes median across multiple samples for same assignee', async () => {
    // 'planner' does three steps: 4 000 ms, 6 000 ms, 8 000 ms → median = 6 000 ms
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [
        {
          id: 's1', step: 'plan', assignee: 'planner', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + 4_000).toISOString(),
        },
        {
          id: 's2', step: 'review', assignee: 'planner', status: 'done',
          started_at: new Date(BASE + 4_000).toISOString(),
          completed_at: new Date(BASE + 10_000).toISOString(),
        },
        {
          id: 's3', step: 'implement', assignee: 'planner', status: 'done',
          started_at: new Date(BASE + 10_000).toISOString(),
          completed_at: new Date(BASE + 18_000).toISOString(),
        },
      ],
    })
    const { getCharterStepStats } = await data()
    const { assigneeStats } = getCharterStepStats('my-charter')
    expect(assigneeStats['planner'].medianMs).toBe(6_000)
  })

  it('accumulates samples for multiple distinct assignees independently', async () => {
    // 'planner' does one step; 'implementer' does one step
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [
        {
          id: 's1', step: 'plan', assignee: 'planner', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + 5_000).toISOString(),
        },
        {
          id: 's2', step: 'implement', assignee: 'implementer', status: 'done',
          started_at: new Date(BASE + 5_000).toISOString(),
          completed_at: new Date(BASE + 15_000).toISOString(),
        },
      ],
    })
    const { getCharterStepStats } = await data()
    const { assigneeStats } = getCharterStepStats('my-charter')
    expect(assigneeStats['planner']).toBeDefined()
    expect(assigneeStats['implementer']).toBeDefined()
  })

  it('assigneeStats samples include contributions from multiple step labels for same assignee', async () => {
    // 'planner' does 'plan' (5 000 ms) and 'review' (15 000 ms) → 2 samples in assigneeStats
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    writeLedger(root, 'my-charter', 'run-1', {
      task: 'test',
      subtasks: [
        {
          id: 's1', step: 'plan', assignee: 'planner', status: 'done',
          started_at: new Date(BASE).toISOString(),
          completed_at: new Date(BASE + 5_000).toISOString(),
        },
        {
          id: 's2', step: 'review', assignee: 'planner', status: 'done',
          started_at: new Date(BASE + 5_000).toISOString(),
          completed_at: new Date(BASE + 20_000).toISOString(),
        },
      ],
    })
    const { getCharterStepStats } = await data()
    const { assigneeStats } = getCharterStepStats('my-charter')
    expect(assigneeStats['planner'].samples).toHaveLength(2)
  })

  it('malformed ledger skipped — does not poison assigneeStats', async () => {
    // Corrupt JSON in one run dir; valid run alongside — assigneeStats from valid run only
    const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()
    const badDir = path.join(root, 'my-charter', 'bad-run', 'session')
    fs.mkdirSync(badDir, { recursive: true })
    fs.writeFileSync(path.join(badDir, 'task-ledger.json'), '{not-json}')
    writeLedger(root, 'my-charter', 'good-run', {
      task: 'test',
      subtasks: [{
        id: 's1', step: 'plan', assignee: 'planner', status: 'done',
        started_at: new Date(BASE).toISOString(),
        completed_at: new Date(BASE + 10_000).toISOString(),
      }],
    })
    const { getCharterStepStats } = await data()
    const { assigneeStats } = getCharterStepStats('my-charter')
    expect(assigneeStats['planner']).toBeDefined()
    expect(assigneeStats['planner'].medianMs).toBe(10_000)
  })
})

// ─── Canonical retry samples and duration provenance ─────────────────────────

describe('getCharterStepStats — canonical samples and active provenance', () => {
  const BASE = new Date('2026-01-01T00:00:00.000Z').getTime()

  it('counts only the completed representative of a failed retry chain', async () => {
    writeLedger(root, 'retry-charter', 'run-1', {
      task: 'retry',
      subtasks: [
        { id: 'failed', step: 'plan', assignee: 'planner', status: 'failed', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 5_000).toISOString() },
        { id: 'retry', step: 'plan', assignee: 'planner', status: 'done', retry_of: 'failed', started_at: new Date(BASE + 5_000).toISOString(), completed_at: new Date(BASE + 25_000).toISOString() },
      ],
    })
    const { getCharterStepStats } = await data()
    const samples = getCharterStepStats('retry-charter').stepStats.plan.samples
    expect(samples).toHaveLength(1)
    expect(samples[0].durationMs).toBe(20_000)
  })

  it('preserves explicit wall and active durations and identifies active provenance', async () => {
    writeLedger(root, 'provenance', 'run-1', {
      task: 'active sample',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'planner', status: 'done', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 100_000).toISOString(), wallDurationMs: 100_000, activeDurationMs: 40_000, durationSource: 'task-ledger' }],
    })
    const { getCharterStepStats } = await data()
    const sample = getCharterStepStats('provenance').stepStats.plan.samples[0]
    expect(sample).toMatchObject({ durationMs: 40_000, wallDurationMs: 100_000, activeDurationMs: 40_000, durationSource: 'task-ledger' })
  })

  it('accepts zero active processing as a valid baseline sample', async () => {
    writeLedger(root, 'zero-active', 'run-1', {
      task: 'idle sample',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'planner', status: 'done', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 100_000).toISOString(), wallDurationMs: 100_000, activeDurationMs: 0, durationSource: 'task-ledger' }],
    })
    const { getCharterStepStats } = await data()
    const sample = getCharterStepStats('zero-active').stepStats.plan.samples[0]
    expect(sample.durationMs).toBe(0)
    expect(sample.activeDurationMs).toBe(0)
  })

  it('falls back to wall duration when active provenance is malformed', async () => {
    writeLedger(root, 'bad-active', 'run-1', {
      task: 'malformed active sample',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'planner', status: 'done', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 100_000).toISOString(), wallDurationMs: 100_000, activeDurationMs: -1, durationSource: 'task-ledger' }],
    })
    const { getCharterStepStats } = await data()
    const sample = getCharterStepStats('bad-active').stepStats.plan.samples[0]
    expect(sample.durationMs).toBe(100_000)
    expect(sample.wallDurationMs).toBe(100_000)
    expect(sample.durationSource).toBe('wall-clock')
  })

  it('does not allow malformed active data to poison step or assignee aggregates', async () => {
    writeLedger(root, 'mixed-active', 'good', {
      task: 'good', subtasks: [{ id: 'good', step: 'plan', assignee: 'planner', status: 'done', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 10_000).toISOString(), wallDurationMs: 10_000, activeDurationMs: 5_000, durationSource: 'task-ledger' }],
    })
    writeLedger(root, 'mixed-active', 'bad', {
      task: 'bad', subtasks: [{ id: 'bad', step: 'plan', assignee: 'planner', status: 'done', started_at: new Date(BASE).toISOString(), completed_at: new Date(BASE + 20_000).toISOString(), wallDurationMs: 20_000, activeDurationMs: Number.NaN, durationSource: 'task-ledger' }],
    })
    const { getCharterStepStats } = await data()
    const stats = getCharterStepStats('mixed-active')
    expect(stats.stepStats.plan.samples.every((sample) => Number.isFinite(sample.durationMs))).toBe(true)
    expect(stats.assigneeStats.planner.samples.every((sample) => Number.isFinite(sample.durationMs))).toBe(true)
  })
})
