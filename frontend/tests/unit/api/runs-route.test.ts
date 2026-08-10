import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { listRunsPage } = vi.hoisted(() => ({ listRunsPage: vi.fn() }))
vi.mock('@/lib/data/runs', () => ({ listRunsPage, listRuns: listRunsPage }))

function request(query = ''): NextRequest {
  return new NextRequest(`http://localhost/api/v0/runs${query}`)
}

async function invoke(query = '') {
  const { GET } = await import('@/app/api/v0/runs/route')
  const response = await GET(request(query))
  return { response, body: (await response.json()) as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  listRunsPage
    .mockReset()
    .mockImplementation((options: Record<string, unknown>) => ({
      items: [],
      total: 0,
      page: options.page ?? 1,
      page_size: options.page_size ?? 50,
    }))
})

describe('GET /api/v0/runs canonical pagination and validation', () => {
  it('returns the exact canonical empty envelope', async () => {
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body).toEqual({ items: [], total: 0, page: 1, page_size: 50 })
  })

  it('serializes complete duration breakdown fields for completed and active list items', async () => {
    const breakdown = {
      wallClockMs: 600_000, processingMs: 120_000, idleMs: 480_000,
      wallClockQuality: 'exact', processingQuality: 'heuristic', idleQuality: 'heuristic',
      wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
    }
    listRunsPage.mockReturnValueOnce({
      items: [
        { run_id: 'complete', durationMs: 600_000, durationBreakdown: breakdown },
        { run_id: 'active', durationMs: 42_000, durationBreakdown: { ...breakdown, wallClockQuality: 'heuristic' } },
        { run_id: 'legacy', durationMs: 1_000 },
      ], total: 3, page: 1, page_size: 50,
    })
    const { body } = await invoke()
    expect(body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ run_id: 'complete', durationBreakdown: breakdown }),
      expect.objectContaining({ run_id: 'active', durationMs: 42_000 }),
      expect.objectContaining({ run_id: 'legacy', durationMs: 1_000 }),
    ]))
  })

  it('serializes cloned task progress subtasks and keeps optional timing metadata JSON-safe', async () => {
    listRunsPage.mockReturnValueOnce({
      items: [{
        run_id: 'with-ledger',
        taskProgress: {
          done: 1,
          total: 2,
          subtasks: [{ id: 'one', step: 'plan', assignee: 'planner', status: 'done', wallDurationMs: 10_000, activeDurationMs: 5_000, durationSource: 'task-ledger' }],
        },
      }], total: 1, page: 1, page_size: 50,
    })
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body.items).toEqual([expect.objectContaining({
      taskProgress: expect.objectContaining({ done: 1, total: 2, subtasks: [expect.objectContaining({ id: 'one', activeDurationMs: 5_000 })] }),
    })])
    expect(JSON.stringify(body)).not.toContain('undefined')
  })

  it('retains true totals for partial and overflow pages', async () => {
    listRunsPage.mockReturnValueOnce({
      items: [{ run_id: 'last' }],
      total: 101,
      page: 3,
      page_size: 50,
    })
    expect((await invoke('?page=3&page_size=50')).body).toEqual({
      items: [{ run_id: 'last' }],
      total: 101,
      page: 3,
      page_size: 50,
    })
    listRunsPage.mockReturnValueOnce({ items: [], total: 101, page: 99, page_size: 50 })
    expect((await invoke('?page=99&page_size=50')).body).toMatchObject({
      items: [],
      total: 101,
      page: 99,
    })
  })

  it.each([
    '?page=0',
    '?page=-1',
    '?page=1.5',
    '?page=NaN',
    '?page=1&page=2',
    '?page_size=0',
    '?page_size=101',
    '?page_size=2.2',
  ])('rejects invalid canonical pagination: %s', async (query) => {
    expect((await invoke(query)).response.status).toBe(400)
  })

  it('translates divisible legacy limit/offset into the canonical envelope', async () => {
    const { response, body } = await invoke('?limit=20&offset=40')
    expect(response.status).toBe(200)
    expect(listRunsPage).toHaveBeenCalledWith(expect.objectContaining({ page: 3, page_size: 20 }))
    expect(body).toEqual({ items: [], total: 0, page: 3, page_size: 20 })
  })

  it.each([
    '?limit=0&offset=0',
    '?limit=101&offset=0',
    '?limit=20&offset=-1',
    '?limit=20&offset=21',
    '?page=1&limit=20',
  ])('rejects invalid or mixed legacy pagination: %s', async (query) => {
    expect((await invoke(query)).response.status).toBe(400)
  })

  it('rejects unknown canonical status and selected outcome aliases', async () => {
    expect((await invoke('?status=wat')).response.status).toBe(400)
    expect((await invoke('?outcome=wat')).response.status).toBe(400)
  })

  it('uses the legacy outcome alias only when status is absent', async () => {
    expect((await invoke('?outcome=running')).response.status).toBe(200)
    expect(listRunsPage).toHaveBeenCalledWith(expect.objectContaining({ status: 'running' }))
  })

  it('lets canonical status presence ignore even an invalid outcome alias', async () => {
    expect((await invoke('?status=completed&outcome=wat')).response.status).toBe(200)
    expect(listRunsPage).toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }))
  })

  it('does not let a valid outcome rescue invalid canonical status', async () => {
    expect((await invoke('?status=wat&outcome=running')).response.status).toBe(400)
  })
})
