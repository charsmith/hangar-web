import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { listRunsPage, listProjectsPage } = vi.hoisted(() => ({
  listRunsPage: vi.fn(),
  listProjectsPage: vi.fn(),
}))
vi.mock('@/lib/data/runs', () => ({ listRunsPage, listProjectsPage }))

function request(path: string): NextRequest {
  return new NextRequest(`http://localhost${path}`)
}

async function runs(path = '/api/v0/runs') {
  const { GET } = await import('@/app/api/v0/runs/route')
  const response = await GET(request(path))
  return { response, body: await response.json() as Record<string, unknown> }
}

async function projects(path = '/api/v0/projects') {
  const { GET } = await import('@/app/api/v0/projects/route')
  const response = await GET(request(path))
  return { response, body: await response.json() as Record<string, unknown> }
}

beforeEach(() => {
  vi.resetModules()
  listRunsPage.mockReset().mockReturnValue({ items: [], total: 0, page: 1, page_size: 50 })
  listProjectsPage.mockReset().mockReturnValue({ items: [], total: 0, page: 1, page_size: 50 })
})

describe('GET /api/v0/runs project validation and forwarding', () => {
  it.each([
    '?project=',
    '?project=../secret',
    '?project=a%2Fb',
    '?project=%00bad',
    `?project=${'x'.repeat(256)}`,
    '?project=alpha&project=beta',
  ])('rejects unsafe, empty, overlong, or repeated project query %s', async (query) => {
    expect((await runs(`/api/v0/runs${query}`)).response.status).toBe(400)
    expect(listRunsPage).not.toHaveBeenCalled()
  })

  it('maps reserved __none__ to null and preserves literal null as a named project', async () => {
    await runs('/api/v0/runs?project=__none__')
    expect(listRunsPage).toHaveBeenCalledWith(expect.objectContaining({ project: null }))
    listRunsPage.mockClear()
    await runs('/api/v0/runs?project=null')
    expect(listRunsPage).toHaveBeenCalledWith(expect.objectContaining({ project: 'null' }))
  })

  it('forwards exact named projects alongside charter/status/search and divisible legacy pagination', async () => {
    await runs('/api/v0/runs?project=alpha&charter=c&status=running&search=needle&limit=20&offset=40')
    expect(listRunsPage).toHaveBeenCalledWith({
      project: 'alpha', charter: 'c', status: 'running', search: 'needle', page: 3, page_size: 20,
    })
  })

  it('returns a safe 500 envelope when project listing fails', async () => {
    listRunsPage.mockImplementationOnce(() => { throw new Error('filesystem details') })
    const { response, body } = await runs('/api/v0/runs?project=alpha')
    expect(response.status).toBe(500)
    expect(body).toEqual({ error: 'Failed to list runs' })
  })
})

describe('GET /api/v0/projects canonical pagination', () => {
  it('returns force-dynamic canonical project envelope and forwards defaults', async () => {
    const route = await import('@/app/api/v0/projects/route')
    expect(route.dynamic).toBe('force-dynamic')
    const { response, body } = await projects()
    expect(response.status).toBe(200)
    expect(body).toEqual({ items: [], total: 0, page: 1, page_size: 50 })
    expect(listProjectsPage).toHaveBeenCalledWith({ page: 1, page_size: 50 })
  })

  it('supports divisible legacy limit and offset pagination', async () => {
    await projects('/api/v0/projects?limit=20&offset=40')
    expect(listProjectsPage).toHaveBeenCalledWith({ page: 3, page_size: 20 })
  })

  it.each([
    '?page=0', '?page_size=101', '?page=1&page=2', '?limit=20&offset=21', '?page=1&limit=20',
  ])('rejects invalid or mixed project pagination %s', async (query) => {
    expect((await projects(`/api/v0/projects${query}`)).response.status).toBe(400)
    expect(listProjectsPage).not.toHaveBeenCalled()
  })

  it('returns a safe 500 response when aggregation throws', async () => {
    listProjectsPage.mockImplementationOnce(() => { throw new Error('filesystem details') })
    const { response, body } = await projects()
    expect(response.status).toBe(500)
    expect(body).toEqual({ error: 'Failed to list projects' })
  })
})
