import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getRun } = vi.hoisted(() => ({ getRun: vi.fn() }))
vi.mock('@/lib/data/runs', () => ({ getRun }))

async function invoke(charter = 'demo', runId = 'run-1') {
  const { GET } = await import('@/app/api/v0/runs/[charter]/[run_id]/route')
  const response = await GET(new NextRequest(`http://localhost/api/v0/runs/${charter}/${runId}`), {
    params: Promise.resolve({ charter, run_id: runId }),
  })
  return { response, body: await response.json() as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  getRun.mockReset()
})

describe('GET /api/v0/runs/:charter/:run_id duration contract', () => {
  it('returns detail duration breakdown unchanged instead of dropping quality/source metadata', async () => {
    const breakdown = {
      wallClockMs: 600_000, processingMs: 120_000, idleMs: 480_000,
      wallClockQuality: 'exact', processingQuality: 'heuristic', idleQuality: 'heuristic',
      wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
    }
    getRun.mockReturnValue({ run_id: 'run-1', durationMs: 600_000, durationBreakdown: breakdown })
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body).toEqual({ run_id: 'run-1', durationMs: 600_000, durationBreakdown: breakdown })
  })

  it('strips list-only task progress from detail payloads while preserving duration fields', async () => {
    const breakdown = {
      wallClockMs: 10_000, processingMs: 5_000, idleMs: 5_000,
      wallClockQuality: 'exact', processingQuality: 'exact', idleQuality: 'exact',
      wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
    }
    getRun.mockReturnValue({
      run_id: 'run-1', durationMs: 10_000, durationBreakdown: breakdown,
      taskProgress: { done: 1, total: 1, subtasks: [{ id: 'one', status: 'done' }] },
    })
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body).toEqual({ run_id: 'run-1', durationMs: 10_000, durationBreakdown: breakdown })
  })

  it('retains legacy detail payloads without requiring durationBreakdown', async () => {
    getRun.mockReturnValue({ run_id: 'legacy', durationMs: 1_000 })
    const { response, body } = await invoke('demo', 'legacy')
    expect(response.status).toBe(200)
    expect(body).toEqual({ run_id: 'legacy', durationMs: 1_000 })
  })

  it('rejects unsafe path parameters before reading the filesystem', async () => {
    const { response, body } = await invoke('../escape', 'run-1')
    expect(response.status).toBe(400)
    expect(body).toEqual({ error: 'Invalid path parameters' })
    expect(getRun).not.toHaveBeenCalled()
  })

  it('returns not found when the data layer has no matching run', async () => {
    getRun.mockReturnValue(null)
    const { response, body } = await invoke()
    expect(response.status).toBe(404)
    expect(body).toEqual({ error: 'Run not found' })
  })

  it('returns a safe 500 response when the data layer throws', async () => {
    getRun.mockImplementation(() => { throw new Error('disk failure') })
    const { response, body } = await invoke()
    expect(response.status).toBe(500)
    expect(body).toEqual({ error: 'Failed to load run' })
  })
})
