import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getCharter } = vi.hoisted(() => ({ getCharter: vi.fn() }))
vi.mock('@/lib/data/charters', () => ({ getCharter }))

async function invoke(name = 'demo') {
  const { GET } = await import('@/app/api/v0/charters/[name]/route')
  const response = await GET(new NextRequest(`http://localhost/api/v0/charters/${name}`), {
    params: Promise.resolve({ name }),
  })
  return { response, body: await response.json() as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  getCharter.mockReset()
})

describe('GET /api/v0/charters/:name recent run duration compatibility', () => {
  it('serializes enriched recent runs for charter history without transforming their breakdown', async () => {
    const breakdown = {
      wallClockMs: 300_000, processingMs: 60_000, idleMs: 240_000,
      wallClockQuality: 'exact', processingQuality: 'heuristic', idleQuality: 'heuristic',
      wallClockSource: 'manifest', processingSource: 'task-ledger', idleSource: 'task-ledger',
    }
    getCharter.mockReturnValue({ name: 'demo', recentRuns: [{ run_id: 'r', durationMs: 300_000, durationBreakdown: breakdown }] })
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body).toEqual({ name: 'demo', recentRuns: [{ run_id: 'r', durationMs: 300_000, durationBreakdown: breakdown }] })
  })

  it('keeps old charter recent-run payloads renderable when the breakdown is absent', async () => {
    getCharter.mockReturnValue({ name: 'legacy', recentRuns: [{ run_id: 'r', durationMs: 1_000 }] })
    const { response, body } = await invoke('legacy')
    expect(response.status).toBe(200)
    expect(body).toEqual({ name: 'legacy', recentRuns: [{ run_id: 'r', durationMs: 1_000 }] })
  })
})
