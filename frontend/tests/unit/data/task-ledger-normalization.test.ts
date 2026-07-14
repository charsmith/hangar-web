/**
 * Tests for schema-version-aware parsing in getRunTaskLedger.
 * RED phase — the new normalization behaviour (schema_version dispatch +
 * unversioned heuristics) does not exist yet, so every test here fails.
 */
import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { tempDir } from '../test-fs'

vi.mock('server-only', () => ({}))

const originalEnv = { ...process.env }
let root: string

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
// Schema version dispatch
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — schema_version dispatch', () => {
  it('returns null when schema_version is 2 (unsupported future version)', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 2,
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('c', 'r1')).toBeNull()
  })

  it('returns null when schema_version is string "1" (not integer 1)', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: '1',
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    expect(getRunTaskLedger('c', 'r1')).toBeNull()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// V1 path (schema_version: 1)
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — V1 path', () => {
  it('returns valid TaskLedger for minimal V1 fixture', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { status: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].status).toBe('done')
  })

  it('falls back to heuristics when V1 subtasks is a non-array string', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 'test',
      subtasks: 'nope',
    })
    const { getRunTaskLedger } = await data()
    // strict V1 fails (subtasks not array) → heuristic fallback → empty subtasks
    const result = getRunTaskLedger('c', 'r1')
    expect(result).not.toBeNull()
    expect(result!.subtasks).toHaveLength(0)
  })

  it('falls back to heuristics when V1 task field is missing', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      subtasks: [],
    })
    const { getRunTaskLedger } = await data()
    // strict V1 fails (task not string) → heuristic fallback → empty task string
    const result = getRunTaskLedger('c', 'r1')
    expect(result).not.toBeNull()
    expect(result!.task).toBe('')
  })

  it('falls back to heuristics when V1 subtask is missing step (uses name→step mapping)', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 't',
      subtasks: [{ id: 's1', name: 'Plan', assignee: 'a', status: 'pending' }],
    })
    const { getRunTaskLedger } = await data()
    // strict V1 fails (step missing) → heuristic maps name→step
    const result = getRunTaskLedger('c', 'r1')
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].step).toBe('Plan')
  })

  it('falls back to heuristics when V1 subtask has non-standard status', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 't',
      subtasks: [{ id: 's1', step: 'x', assignee: 'a', status: 'dispatched' }],
    })
    const { getRunTaskLedger } = await data()
    // strict V1 fails (status not in enum) → heuristic normalises dispatched→running
    const result = getRunTaskLedger('c', 'r1')
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].status).toBe('running')
  })

  it('returns valid TaskLedger when V1 subtask has status "skipped"', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 't',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'skipped' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { status: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].status).toBe('skipped')
  })

  it('returns TaskLedger with retry_of when V1 subtask has string retry_of', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 't',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', retry_of: 'prev-id' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { retry_of?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].retry_of).toBe('prev-id')
  })

  it('falls back to heuristics when V1 subtask has non-string retry_of (e.g. 42)', async () => {
    writeLedger(root, 'c', 'r1', {
      schema_version: 1,
      task: 't',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', retry_of: 42 }],
    })
    const { getRunTaskLedger } = await data()
    // strict V1 fails (retry_of not string) → heuristic fallback → retry_of omitted
    const result = getRunTaskLedger('c', 'r1')
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].retry_of).toBeUndefined()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — array field fallback
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned array field fallback', () => {
  it('uses subtasks array when present (no schema_version)', async () => {
    writeLedger(root, 'c', 'r1', {
      task: 'test',
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: unknown[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks).toHaveLength(1)
  })

  it('uses steps array when subtasks absent', async () => {
    writeLedger(root, 'c', 'r1', {
      task: 'test',
      steps: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: unknown[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks).toHaveLength(1)
  })

  it('uses tasks array when subtasks and steps absent', async () => {
    writeLedger(root, 'c', 'r1', {
      task: 'test',
      tasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: unknown[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks).toHaveLength(1)
  })

  it('returns empty subtasks when no array field found', async () => {
    writeLedger(root, 'c', 'r1', { task: 'test' })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { task: string; subtasks: unknown[] } | null
    expect(result).not.toBeNull()
    expect(result!.task).toBe('test')
    expect(result!.subtasks).toEqual([])
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — step label fallback
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned step label fallback', () => {
  it('uses step field directly when present', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'Plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { step: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].step).toBe('Plan')
  })

  it('falls back to name field when step is absent', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', name: 'Plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { step: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].step).toBe('Plan')
  })

  it('falls back to title field when step and name are absent', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', title: 'Plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { step: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].step).toBe('Plan')
  })

  it('falls back to scope field when step, name and title are absent', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', scope: 'Plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { step: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].step).toBe('Plan')
  })

  it('uses literal "Step" when no label field present', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { step: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].step).toBe('Step')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — assignee fallback
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned assignee fallback', () => {
  it('uses assignee field directly when present', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'planner', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { assignee: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].assignee).toBe('planner')
  })

  it('falls back to agent field when assignee absent', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', agent: 'planner', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { assignee: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].assignee).toBe('planner')
  })

  it('falls back to role field when assignee and agent absent', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', role: 'planner', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { assignee: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].assignee).toBe('planner')
  })

  it('uses "unknown" when no assignee-like field present', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { assignee: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].assignee).toBe('unknown')
  })

  it('uses "unknown" when assignee is a non-string (42)', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 42, status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { assignee: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].assignee).toBe('unknown')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — status normalization
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned status normalization', () => {
  async function normalizedStatus(rawStatus: unknown): Promise<string | null> {
    vi.resetModules()
    process.env.AGENT_TEAMS_DIR = root
    const runId = `run-${Math.random().toString(36).slice(2)}`
    writeLedger(root, 'c', runId, {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: rawStatus }],
    })
    const mod = await import('@/lib/data/runs') as Record<string, (...args: unknown[]) => unknown>
    const result = mod.getRunTaskLedger('c', runId) as { subtasks: { status: string }[] } | null
    return result?.subtasks[0].status ?? null
  }

  it('normalizes "done" → "done"', async () => {
    expect(await normalizedStatus('done')).toBe('done')
  })

  it('normalizes "complete" → "done"', async () => {
    expect(await normalizedStatus('complete')).toBe('done')
  })

  it('normalizes "completed" → "done"', async () => {
    expect(await normalizedStatus('completed')).toBe('done')
  })

  it('normalizes "complete_pass" → "done"', async () => {
    expect(await normalizedStatus('complete_pass')).toBe('done')
  })

  it('normalizes "completed_pass" → "done"', async () => {
    expect(await normalizedStatus('completed_pass')).toBe('done')
  })

  it('normalizes "completed_no_usable_response" → "done"', async () => {
    expect(await normalizedStatus('completed_no_usable_response')).toBe('done')
  })

  it('normalizes "failed" → "failed"', async () => {
    expect(await normalizedStatus('failed')).toBe('failed')
  })

  it('normalizes "blocked" → "failed"', async () => {
    expect(await normalizedStatus('blocked')).toBe('failed')
  })

  it('normalizes "running" → "running"', async () => {
    expect(await normalizedStatus('running')).toBe('running')
  })

  it('normalizes "in_progress" → "running"', async () => {
    expect(await normalizedStatus('in_progress')).toBe('running')
  })

  it('normalizes "skipped" → "skipped"', async () => {
    expect(await normalizedStatus('skipped')).toBe('skipped')
  })

  it('normalizes "not_needed" → "skipped"', async () => {
    expect(await normalizedStatus('not_needed')).toBe('skipped')
  })

  it('normalizes unknown string → "pending"', async () => {
    expect(await normalizedStatus('some-weird-value')).toBe('pending')
  })

  it('normalizes undefined status → "pending"', async () => {
    expect(await normalizedStatus(undefined)).toBe('pending')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — id field
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned id field', () => {
  it('preserves string id from subtask item', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 'my-id', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { id: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].id).toBe('my-id')
  })

  it('uses stringified index "0" when id is a non-string (123)', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 123, step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { id: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].id).toBe('0')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — optional string fields
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned optional string fields', () => {
  it('copies msg_id when it is a string', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', msg_id: 'abc' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { msg_id?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].msg_id).toBe('abc')
  })

  it('drops msg_id when it is a non-string (99)', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', msg_id: 99 }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { msg_id?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].msg_id).toBeUndefined()
  })

  it('copies started_at when present as a string', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', started_at: '2026-01-01T00:00:00Z' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { started_at?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].started_at).toBe('2026-01-01T00:00:00Z')
  })

  it('copies completed_at when present as a string', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', completed_at: '2026-01-01T00:01:00Z' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { completed_at?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].completed_at).toBe('2026-01-01T00:01:00Z')
  })

  it('copies retry_of when it is a string', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done', retry_of: 'prev-id' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { retry_of?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].retry_of).toBe('prev-id')
  })

  it('leaves retry_of undefined when not present', async () => {
    writeLedger(root, 'c', 'r1', {
      subtasks: [{ id: 's1', step: 'plan', assignee: 'a', status: 'done' }],
    })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { subtasks: { retry_of?: string }[] } | null
    expect(result).not.toBeNull()
    expect(result!.subtasks[0].retry_of).toBeUndefined()
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Unversioned — task field
// ─────────────────────────────────────────────────────────────────────────────

describe('getRunTaskLedger — unversioned task field', () => {
  it('preserves task string when present', async () => {
    writeLedger(root, 'c', 'r1', { task: 'my task', subtasks: [] })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { task: string } | null
    expect(result).not.toBeNull()
    expect(result!.task).toBe('my task')
  })

  it('uses empty string for task when absent', async () => {
    writeLedger(root, 'c', 'r1', { subtasks: [] })
    const { getRunTaskLedger } = await data()
    const result = getRunTaskLedger('c', 'r1') as { task: string } | null
    expect(result).not.toBeNull()
    expect(result!.task).toBe('')
  })
})
