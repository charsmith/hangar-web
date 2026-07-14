/**
 * Tests for buildRetryChains, logicalStatus, and computeTaskProgress
 * in @/lib/utils/retryChains.
 *
 * RED phase — the module does not exist yet; tests fail with "module not found".
 */
import { describe, it, expect } from 'vitest'
import { buildRetryChains, logicalStatus, computeTaskProgress } from '@/lib/utils/retryChains'
import type { TaskSubtask } from '@/lib/types/task'

// ─── helper ─────────────────────────────────────────────────────────────────

function makeSubtask(
  overrides: Partial<TaskSubtask> & { id: string; status: TaskSubtask['status'] }
): TaskSubtask {
  return { step: 'plan', assignee: 'planner', ...overrides }
}

// ─── buildRetryChains ────────────────────────────────────────────────────────

describe('buildRetryChains', () => {
  it('groups subtasks into a single chain by retry_of root', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
    ]
    const chains = buildRetryChains(subtasks)
    expect(chains).toHaveLength(1)
    expect(chains[0].map((s) => s.id)).toEqual(expect.arrayContaining(['st-1', 'st-1-r1']))
    expect(chains[0]).toHaveLength(2)
  })

  it('places a direct subtask (no retry_of) into its own chain', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'pending' }),
    ]
    const chains = buildRetryChains(subtasks)
    expect(chains).toHaveLength(2)
    // Each chain has exactly one member
    expect(chains.every((chain) => chain.length === 1)).toBe(true)
  })

  it('with cyclic retry_of terminates and each cyclic id becomes its own root', () => {
    const subtasks = [
      makeSubtask({ id: 'A', status: 'pending', retry_of: 'B' }),
      makeSubtask({ id: 'B', step: 'impl', status: 'pending', retry_of: 'A' }),
    ]
    // Must not infinite-loop; cycles each become their own chain
    expect(() => buildRetryChains(subtasks)).not.toThrow()
    const chains = buildRetryChains(subtasks)
    // Each of A and B forms its own chain because their retry_of points to a cycle
    expect(chains).toHaveLength(2)
  })

  it('with orphan retry_of (absent parent) makes orphan its own root', () => {
    const subtasks = [
      makeSubtask({ id: 'st-r1', status: 'done', retry_of: 'st-nonexistent' }),
    ]
    const chains = buildRetryChains(subtasks)
    expect(chains).toHaveLength(1)
    expect(chains[0][0].id).toBe('st-r1')
  })

  it('preserves insertion order of root IDs', () => {
    const subtasks = [
      makeSubtask({ id: 'beta', step: 'impl', status: 'pending' }),
      makeSubtask({ id: 'alpha', status: 'done' }),
    ]
    const chains = buildRetryChains(subtasks)
    expect(chains).toHaveLength(2)
    // First root in insertion order is 'beta'
    expect(chains[0][0].id).toBe('beta')
    expect(chains[1][0].id).toBe('alpha')
  })
})

// ─── logicalStatus ───────────────────────────────────────────────────────────

describe('logicalStatus', () => {
  it('returns done when any chain member is done (even if others failed)', () => {
    const chain = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
    ]
    expect(logicalStatus(chain)).toBe('done')
  })

  it('returns skipped when any member is skipped and none done', () => {
    const chain = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'skipped', retry_of: 'st-1' }),
    ]
    expect(logicalStatus(chain)).toBe('skipped')
  })

  it('returns running when last member is running and none done', () => {
    const chain = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'running', retry_of: 'st-1', started_at: '2026-01-01T00:00:00Z' }),
    ]
    expect(logicalStatus(chain)).toBe('running')
  })

  it('returns failed when all members are failed', () => {
    const chain = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'failed', retry_of: 'st-1' }),
    ]
    expect(logicalStatus(chain)).toBe('failed')
  })

  it('returns pending when no member has active status', () => {
    const chain = [makeSubtask({ id: 'st-1', status: 'pending' })]
    expect(logicalStatus(chain)).toBe('pending')
  })
})

// ─── computeTaskProgress ─────────────────────────────────────────────────────

describe('computeTaskProgress', () => {
  it('returns { done: 0, total: 0 } for empty array', () => {
    expect(computeTaskProgress([])).toEqual({ done: 0, total: 0 })
  })

  it('returns { done: 1, total: 1 } for single done subtask', () => {
    const subtasks = [makeSubtask({ id: 'st-1', status: 'done' })]
    expect(computeTaskProgress(subtasks)).toEqual({ done: 1, total: 1 })
  })

  it('counts retry chain (failed+done) as 1 total and 1 done', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'failed' }),
      makeSubtask({ id: 'st-1-r1', status: 'done', retry_of: 'st-1' }),
    ]
    expect(computeTaskProgress(subtasks)).toEqual({ done: 1, total: 1 })
  })

  it('counts pending chain as 1 total and 0 done', () => {
    const subtasks = [makeSubtask({ id: 'st-1', status: 'pending' })]
    expect(computeTaskProgress(subtasks)).toEqual({ done: 0, total: 1 })
  })

  it('returns { done: 1, total: 2 } for one done chain and one pending chain', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'done' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'pending' }),
    ]
    expect(computeTaskProgress(subtasks)).toEqual({ done: 1, total: 2 })
  })

  it('does not count skipped chains as done', () => {
    const subtasks = [
      makeSubtask({ id: 'st-1', status: 'skipped' }),
      makeSubtask({ id: 'st-2', step: 'impl', status: 'done' }),
    ]
    // skipped = 0 done for that chain, done = 1 done → total: 2, done: 1
    expect(computeTaskProgress(subtasks)).toEqual({ done: 1, total: 2 })
  })
})
