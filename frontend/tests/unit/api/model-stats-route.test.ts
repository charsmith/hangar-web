import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getModelStats } = vi.hoisted(() => ({ getModelStats: vi.fn() }))
vi.mock('@/lib/data/models', () => ({ getModelStats }))

async function invoke() {
  const { GET } = await import('@/app/api/v0/model-stats/route')
  const response = await GET()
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
  })

  it('returns 500 with error body when getModelStats() throws', async () => {
    getModelStats.mockImplementation(() => {
      throw new Error('disk read failed')
    })
    const { response, body } = await invoke()
    expect(response.status).toBe(500)
    expect(body).toEqual({ error: 'Failed to load model stats' })
  })
})
