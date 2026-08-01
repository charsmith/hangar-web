import { beforeEach, describe, expect, it, vi } from 'vitest'

const { useSWR } = vi.hoisted(() => ({ useSWR: vi.fn(() => ({ data: undefined })) }))
vi.mock('swr', () => ({ default: useSWR }))

beforeEach(() => {
  vi.resetModules()
  useSWR.mockClear()
  vi.stubGlobal('fetch', vi.fn())
})

describe('commit API hook regressions', () => {
  it('encodes every run-commits path segment and includes pagination in the stable key', async () => {
    const api = await import('@/lib/api')
    const useRunCommits = api.useRunCommits as unknown as (...args: unknown[]) => unknown
    useRunCommits('charter/name', 'run/id', false, { page: 2, page_size: 10 })
    const key = useSWR.mock.calls.at(-1)?.[0]
    expect(key).toBe('/api/v0/runs/charter%2Fname/run%2Fid/commits?page=2&page_size=10')
  })

  it('exposes the server 503 response body through the dedicated commit detail fetcher', async () => {
    const api = await import('@/lib/api')
    api.useCommitDetail('charter', 'run', 'a'.repeat(40), 0)
    const fetcher = useSWR.mock.calls.at(-1)?.[1] as (url: string) => Promise<unknown>
    vi.mocked(fetch).mockResolvedValueOnce(new Response('Diff unavailable: retained worktree was removed', { status: 503 }))
    await expect(fetcher('/api/v0/runs/charter/run/commits/' + 'a'.repeat(40) + '?worktree=0')).rejects.toMatchObject({
      name: 'ApiError', status: 503, message: 'Diff unavailable: retained worktree was removed',
    })
  })
})
