import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { listChartersPage } = vi.hoisted(() => ({ listChartersPage: vi.fn() }))
vi.mock('@/lib/data/charters', () => ({ listChartersPage, listCharters: listChartersPage }))

async function invoke(query = '') {
  const { GET } = await import('@/app/api/v0/charters/route')
  const response = await GET(new NextRequest(`http://localhost/api/v0/charters${query}`))
  return { response, body: (await response.json()) as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  listChartersPage
    .mockReset()
    .mockImplementation((options: Record<string, unknown>) => ({
      items: [],
      total: 0,
      page: options?.page ?? 1,
      page_size: options?.page_size ?? 50,
    }))
})

describe('GET /api/v0/charters pagination contract', () => {
  it('returns the exact canonical envelope for empty and overflow pages', async () => {
    expect((await invoke()).body).toEqual({ items: [], total: 0, page: 1, page_size: 50 })
    listChartersPage.mockReturnValueOnce({ items: [], total: 7, page: 9, page_size: 2 })
    expect((await invoke('?page=9&page_size=2')).body).toEqual({
      items: [],
      total: 7,
      page: 9,
      page_size: 2,
    })
  })

  it.each([
    '?page=0',
    '?page=-1',
    '?page=1.2',
    '?page_size=0',
    '?page_size=101',
    '?page=1&limit=20',
  ])('returns 400 for invalid or mixed pagination %s', async (query) => {
    expect((await invoke(query)).response.status).toBe(400)
  })

  it('translates valid legacy limit and offset', async () => {
    const { body } = await invoke('?limit=25&offset=50')
    expect(listChartersPage).toHaveBeenCalledWith({ page: 3, page_size: 25 })
    expect(body).toEqual({ items: [], total: 0, page: 3, page_size: 25 })
  })

  it.each([
    '?limit=0&offset=0',
    '?limit=101&offset=0',
    '?limit=20&offset=-1',
    '?limit=20&offset=21',
  ])('rejects invalid legacy pagination %s', async (query) => {
    expect((await invoke(query)).response.status).toBe(400)
  })

  it('does not inflate total with a hidden duplicate and keeps extension precedence in items', async () => {
    listChartersPage.mockReturnValueOnce({
      items: [{ name: 'duplicate', description: 'yaml winner' }],
      total: 1,
      page: 1,
      page_size: 50,
    })
    const { body } = await invoke()
    expect(body).toMatchObject({
      total: 1,
      items: [{ name: 'duplicate', description: 'yaml winner' }],
    })
  })
})
