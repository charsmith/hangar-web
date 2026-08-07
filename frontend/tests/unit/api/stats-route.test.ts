import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getStats } = vi.hoisted(() => ({ getStats: vi.fn() }))
vi.mock('@/lib/data/runs', () => ({ getStats }))

async function invoke(query = '') {
  const { GET } = await import('@/app/api/v0/stats/route')
  const request = new NextRequest(`http://localhost/api/v0/stats${query}`)
  const response = await GET(request)
  return { response, body: (await response.json()) as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  getStats.mockReset()
  getStats.mockReturnValue({ totalRuns: 0, runsToday: 0, successRate: 0, totalCost: 0, activeRuns: 0, runsByDay: [], costByDay: [], runsByCharter: [] })
})

describe('GET /api/v0/stats selected windows', () => {
  it('defaults an omitted window to fourteen days and returns the data payload', async () => {
    const fixture = { totalRuns: 4, runsByDay: [{ date: '2026-07-20', total: 4 }] }
    getStats.mockReturnValue(fixture)
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body).toEqual(fixture)
    expect(getStats).toHaveBeenCalledWith(14)
  })

  it.each([7, 14, 30] as const)('passes valid window=%s to the data layer', async (days) => {
    await invoke(`?window=${days}`)
    expect(getStats).toHaveBeenCalledWith(days)
  })

  it('accepts canonical window=all and forwards it without changing the payload', async () => {
    const fixture = { totalRuns: 20, runsByDay: [{ date: '2026-01-01', total: 1 }] }
    getStats.mockReturnValue(fixture)
    const { response, body } = await invoke('?window=all')
    expect(response.status).toBe(200)
    expect(body).toEqual(fixture)
    expect(getStats).toHaveBeenCalledWith('all')
  })

  it.each(['all ', 'ALL', 'All'])('rejects noncanonical All Time query value %s', async (value) => {
    const { response, body } = await invoke(`?window=${encodeURIComponent(value)}`)
    expect(response.status).toBe(400)
    expect(body).toEqual({ error: 'Invalid window' })
    expect(getStats).not.toHaveBeenCalled()
  })

  it('rejects duplicate All Time parameters before calling the data layer', async () => {
    const { response, body } = await invoke('?window=all&window=all')
    expect(response.status).toBe(400)
    expect(body).toEqual({ error: 'Invalid window' })
    expect(getStats).not.toHaveBeenCalled()
  })

  it.each(['7&window=14', '0', '-1', '7.5', '31', 'wat'])(
    'rejects duplicate or invalid window query %s before filesystem access',
    async (value) => {
      const query = value.includes('&') ? `?window=${value}` : `?window=${value}`
      const { response, body } = await invoke(query)
      expect(response.status).toBe(400)
      expect(body).toEqual({ error: 'Invalid window' })
      expect(getStats).not.toHaveBeenCalled()
    }
  )

  it('preserves the existing 500 response when data loading fails', async () => {
    getStats.mockImplementation(() => { throw new Error('disk read failed') })
    const { response, body } = await invoke('?window=30')
    expect(response.status).toBe(500)
    expect(body).toEqual({ error: 'Failed to load stats' })
  })
})
