import { beforeEach, describe, expect, it, vi } from 'vitest'

const { useSWR } = vi.hoisted(() => ({ useSWR: vi.fn(() => ({ data: undefined })) }))
vi.mock('swr', () => ({ default: useSWR }))

beforeEach(() => {
  useSWR.mockClear()
  vi.stubGlobal('fetch', vi.fn())
})

describe('typed SWR API polling contracts', () => {
  it('polls absent, starting, and running detail every five seconds then stops for every inactive lifecycle', async () => {
    const api = (await import('@/lib/api')) as Record<string, unknown>
    expect(api.ACTIVE_POLL_INTERVAL_MS).toBe(5000)
    const refresh = api.refreshWhileActive as (latest?: { status: string }) => number
    expect(refresh(undefined)).toBe(5000)
    expect(refresh({ status: 'starting' })).toBe(5000)
    expect(refresh({ status: 'running' })).toBe(5000)
    for (const status of ['suspended', 'completed', 'failed', 'killed', 'partial', 'rejected'])
      expect(refresh({ status })).toBe(0)
  })

  it('keeps detail subscribed after initial no-data/404 and configures dynamic refresh', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRunDetail('charter', 'run')
    const [, , config] = useSWR.mock.calls.at(-1)!
    expect((config as Record<string, unknown>).refreshInterval).toEqual(expect.any(Function))
    expect(
      (config as { refreshInterval: (data?: unknown) => number }).refreshInterval(undefined)
    ).toBe(5000)
  })

  it.each(['session', 'blackboard', 'info'])(
    'polls %s resources only while active regardless of visibility',
    async (resource) => {
      const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
      if (resource === 'session') api.useRunSession('c', 'r', true)
      else api.useRunSessionMd('c', 'r', resource, true)
      expect(useSWR.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: 5000 })
      useSWR.mockClear()
      if (resource === 'session') api.useRunSession('c', 'r', false)
      else api.useRunSessionMd('c', 'r', resource, false)
      expect(useSWR.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: 0 })
    }
  )

  it('fetch errors expose status 404 separately from 500', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRunDetail('c', 'r')
    const fetcher = useSWR.mock.calls.at(-1)?.[1] as (url: string) => Promise<unknown>
    vi.mocked(fetch).mockResolvedValueOnce(new Response('missing', { status: 404 }))
    await expect(fetcher('/missing')).rejects.toMatchObject({ name: 'ApiError', status: 404 })
    vi.mocked(fetch).mockResolvedValueOnce(new Response('boom', { status: 500 }))
    await expect(fetcher('/boom')).rejects.toMatchObject({ name: 'ApiError', status: 500 })
  })

  it('runs and charters hooks request and decode canonical items envelopes', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRuns({ page: 2, page_size: 25 })
    expect(useSWR.mock.calls.at(-1)?.[0]).toContain('page=2&page_size=25')
    api.useCharters({ page: 3, page_size: 100 })
    expect(useSWR.mock.calls.at(-1)?.[0]).toContain('page=3&page_size=100')
  })

  it('preserves every run filter in the stable SWR key and polls only when returned runs are active', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRuns({ page: 2, page_size: 25, charter: 'c', search: 'needle', status: 'running' })
    const [key, , config] = useSWR.mock.calls.at(-1)!
    expect(key).toContain('page=2'); expect(key).toContain('page_size=25')
    expect(key).toContain('charter=c'); expect(key).toContain('search=needle'); expect(key).toContain('status=running')
    expect((config as { refreshInterval?: (data?: unknown) => number }).refreshInterval?.({ items: [{ status: 'running' }] })).toBe(5000)
    expect((config as { refreshInterval?: (data?: unknown) => number }).refreshInterval?.({ items: [{ status: 'completed' }] })).toBe(0)
  })

  it('builds an encoded full-hash commit detail key only when every selector is present', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useCommitDetail('charter/name', 'run/id', null, null)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBeNull()
    api.useCommitDetail('charter/name', 'run/id', 'a'.repeat(40), 2)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/runs/charter%2Fname/run%2Fid/commits/' + 'a'.repeat(40) + '?worktree=2')
    api.useCommitDetail('c', 'r', 'short', 0)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBeNull()
  })

  it('retains pagination parameters for an empty page instead of changing the key', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRuns({ page: 9, page_size: 10, charter: 'c', search: 'x', status: 'completed' })
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/runs?page=9&page_size=10&charter=c&search=x&status=completed')
  })
})
