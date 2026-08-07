import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getModelStats } = vi.hoisted(() => ({ getModelStats: vi.fn() }))
vi.mock('@/lib/data/models', () => ({ getModelStats }))

async function invoke(query = '') {
  const { GET } = await import('@/app/api/v0/model-stats/route')
  const request = new NextRequest(`http://localhost/api/v0/model-stats${query}`)
  const response = await GET(request)
  return { response, body: (await response.json()) as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  getModelStats.mockReset()
})

describe('GET /api/v0/model-stats', () => {
  it('returns 200 with the payload from getModelStats()', async () => {
    const fixture = {
      models: [
        {
          model: 'Sonnet 4.6',
          rawModel: 'Sonnet 4.6',
          runs: 3,
          turns: 10,
          inputTokens: 1000,
          outputTokens: 500,
          cacheReadTokens: 100,
          cacheWriteTokens: 50,
          totalTokens: 1650,
          cost: 2.5,
        },
      ],
      costByDay: [{ date: '2026-07-17', costs: [{ model: 'Sonnet 4.6', cost: 2.5 }] }],
    }
    getModelStats.mockReturnValue(fixture)
    const { response, body } = await invoke()
    expect(response.status).toBe(200)
    expect(body).toEqual(fixture)
    expect(getModelStats).toHaveBeenCalledWith(14)
  })

  it.each([7, 14, 30] as const)('passes valid window=%s to the model data layer', async (days) => {
    await invoke(`?window=${days}`)
    expect(getModelStats).toHaveBeenCalledWith(days)
  })

  it('accepts canonical window=all and forwards it without changing the response shape', async () => {
    const fixture = { models: [{ model: 'Opus', cost: 30, runs: 1 }], costByDay: [] }
    getModelStats.mockReturnValue(fixture)
    const { response, body } = await invoke('?window=all')
    expect(response.status).toBe(200)
    expect(body).toEqual(fixture)
    expect(getModelStats).toHaveBeenCalledWith('all')
  })

  it.each(['?window=all&window=all', '?window=all%20', '?window=ALL'])('rejects duplicate or noncanonical All Time query %s', async (query) => {
    const { response, body } = await invoke(query)
    expect(response.status).toBe(400)
    expect(body).toEqual({ error: 'Invalid window' })
    expect(getModelStats).not.toHaveBeenCalled()
  })

  it('passes explicit thirty-day access through without changing the response shape', async () => {
    const fixture = { models: [{ model: 'Opus', cost: 3, runs: 1 }], costByDay: [] }
    getModelStats.mockReturnValue(fixture)
    const { body } = await invoke('?window=30')
    expect(body).toEqual(fixture)
    expect(getModelStats).toHaveBeenCalledWith(30)
  })

  it.each(['?window=7&window=30', '?window=0', '?window=-1', '?window=7.5', '?window=wat'])(
    'rejects invalid query %s without calling the filesystem data layer',
    async (query) => {
      const { response, body } = await invoke(query)
      expect(response.status).toBe(400)
      expect(body).toEqual({ error: 'Invalid window' })
      expect(getModelStats).not.toHaveBeenCalled()
    }
  )

  it('returns 500 with error body when getModelStats() throws', async () => {
    getModelStats.mockImplementation(() => {
      throw new Error('disk read failed')
    })
    const { response, body } = await invoke()
    expect(response.status).toBe(500)
    expect(body).toEqual({ error: 'Failed to load model stats' })
  })
})
