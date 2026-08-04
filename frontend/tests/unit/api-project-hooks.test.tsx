import { beforeEach, describe, expect, it, vi } from 'vitest'

const { useSWR } = vi.hoisted(() => ({ useSWR: vi.fn(() => ({ data: undefined })) }))
vi.mock('swr', () => ({ default: useSWR }))

beforeEach(() => {
  vi.resetModules()
  useSWR.mockClear()
})

describe('project-aware SWR contracts', () => {
  it('omits an undefined project, serializes a named project exactly, and maps null to __none__', async () => {
    const api = await import('@/lib/api') as Record<string, any>
    api.useRuns({ project: undefined, page: 2, page_size: 25 })
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/runs?page=2&page_size=25')
    api.useRuns({ project: 'my project', page: 1, page_size: 25 })
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/runs?project=my+project&page=1&page_size=25')
    api.useRuns({ project: null, page: 1, page_size: 25 })
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/runs?project=__none__&page=1&page_size=25')
    expect(useSWR.mock.calls.at(-1)?.[0]).not.toContain('project=null')
  })

  it('preserves project with all existing runs filters and keeps collection hooks nonpolling', async () => {
    const api = await import('@/lib/api') as Record<string, any>
    api.useRuns({ project: 'alpha', charter: 'c', search: 'Needle', status: 'running', page: 3, page_size: 10 })
    const [key, , config] = useSWR.mock.calls.at(-1)!
    expect(key).toBe('/api/v0/runs?project=alpha&charter=c&search=Needle&status=running&page=3&page_size=10')
    expect(config).toMatchObject({ refreshInterval: 0, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false })
  })

  it('provides a nonpolling useProjects collection hook with canonical pagination keys', async () => {
    const api = await import('@/lib/api') as Record<string, any>
    expect(api.useProjects).toEqual(expect.any(Function))
    api.useProjects({ page: 2, page_size: 10 })
    const [key, , config] = useSWR.mock.calls.at(-1)!
    expect(key).toBe('/api/v0/projects?page=2&page_size=10')
    expect(config).toMatchObject({ refreshInterval: 0, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false })
  })

  it('does not install a refresh function for a project collection containing active rows', async () => {
    const api = await import('@/lib/api') as Record<string, any>
    api.useProjects({ page: 1, page_size: 50 })
    const config = useSWR.mock.calls.at(-1)?.[2] as Record<string, unknown>
    expect(config.refreshInterval).toBe(0)
    expect(config.refreshInterval).not.toEqual(expect.any(Function))
  })
})
