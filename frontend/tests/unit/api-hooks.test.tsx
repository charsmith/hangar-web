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

  it('passes duration breakdown fields through the typed run hooks and tolerates legacy items', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRuns()
    const fetcher = useSWR.mock.calls.at(-1)?.[1] as (url: string) => Promise<unknown>
    const payload = { items: [{ run_id: 'new', durationMs: 600_000, durationBreakdown: { wallClockMs: 600_000, processingMs: null, idleMs: null, wallClockQuality: 'exact', processingQuality: 'unavailable', idleQuality: 'unavailable', wallClockSource: 'manifest', processingSource: 'none', idleSource: 'none' } }, { run_id: 'old', durationMs: 1000 }], total: 2, page: 1, page_size: 50 }
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } }))
    await expect(fetcher('/api/v0/runs')).resolves.toEqual(payload)
  })

  it('preserves every run filter in the stable SWR key without installing a collection polling timer', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRuns({ page: 2, page_size: 25, charter: 'c', search: 'needle', status: 'running' })
    const [key, , config] = useSWR.mock.calls.at(-1)!
    expect(key).toContain('page=2'); expect(key).toContain('page_size=25')
    expect(key).toContain('charter=c'); expect(key).toContain('search=needle'); expect(key).toContain('status=running')
    expect((config as { refreshInterval?: unknown }).refreshInterval).toBe(0)
    expect((config as { refreshInterval?: unknown }).refreshInterval).not.toEqual(expect.any(Function))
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

  it('enforces inactive polling defaults for every per-run resource despite caller overrides', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    const config = { refreshInterval: 99_999, revalidateOnFocus: true, revalidateOnReconnect: true, shouldRetryOnError: true, errorRetryInterval: 1 }
    const calls: Array<() => unknown> = [
      () => api.useRunCommits('c', 'r', false, config),
      () => api.useRunInput('c', 'r', false, config),
      () => api.useRunOutput('c', 'r', false, config),
      () => api.useRunCharterYaml('c', 'r', false, config),
      () => api.useRunSession('c', 'r', false, config),
      () => api.useRunSessionMd('c', 'r', 'info', false, config),
      () => api.useRunTasks('c', 'r', false, config),
      () => api.useRunAgents('c', 'r', false, config),
      () => api.useRunAgent('c', 'r', 'planner', false, config),
    ]
    for (const call of calls) {
      useSWR.mockClear(); call()
      const options = useSWR.mock.calls.at(-1)?.[2] as Record<string, unknown>
      expect(options).toMatchObject({ refreshInterval: 0, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false, errorRetryInterval: 0 })
    }
  })

  it('enforces active five-second polling and reconnect/retry defaults for every per-run resource', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    const config = { refreshInterval: 99_999, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false, errorRetryInterval: 1 }
    const calls: Array<() => unknown> = [
      () => api.useRunCommits('c', 'r', true, config),
      () => api.useRunInput('c', 'r', true, config),
      () => api.useRunOutput('c', 'r', true, config),
      () => api.useRunCharterYaml('c', 'r', true, config),
      () => api.useRunSession('c', 'r', true, config),
      () => api.useRunSessionMd('c', 'r', 'info', true, config),
      () => api.useRunTasks('c', 'r', true, config),
      () => api.useRunAgents('c', 'r', true, config),
      () => api.useRunAgent('c', 'r', 'planner', true, config),
    ]
    for (const call of calls) {
      useSWR.mockClear(); call()
      const options = useSWR.mock.calls.at(-1)?.[2] as Record<string, unknown>
      expect(options).toMatchObject({ refreshInterval: 5000, revalidateOnFocus: true, revalidateOnReconnect: true, shouldRetryOnError: true, errorRetryInterval: 5000 })
    }
  })

  it('keeps detail conservative and stops polling when a running record has a valid completion timestamp', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRunDetail('c', 'r')
    const options = useSWR.mock.calls.at(-1)?.[2] as { refreshInterval: (latest?: unknown) => number; revalidateOnFocus?: boolean; revalidateOnReconnect?: boolean }
    expect(options.refreshInterval({ status: 'running', completed: '2026-01-01T00:00:00Z' })).toBe(0)
    expect(options.refreshInterval({ status: 'running', completed: 'not-a-date' })).toBe(5000)
    expect(options.revalidateOnFocus).toBe(false)
    expect(options.revalidateOnReconnect).toBe(false)
  })

  it('gives collection hooks one shared non-polling SWR contract with a one-second dedupe window', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    const collectionHooks = [api.useStats, api.useRuns, api.useCharters, api.useModelStats]
    for (const hook of collectionHooks) {
      useSWR.mockClear()
      if (hook === api.useRuns) hook({})
      else hook()
      const options = useSWR.mock.calls.at(-1)?.[2] as Record<string, unknown>
      expect(options).toMatchObject({
        refreshInterval: 0,
        revalidateOnFocus: false,
        revalidateOnReconnect: false,
        shouldRetryOnError: false,
        errorRetryInterval: 0,
        dedupingInterval: 1000,
      })
      expect(options.refreshInterval).not.toEqual(expect.any(Function))
    }
  })

  it('does not create an active refresh timer for a runs collection containing active rows', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useRuns({ charter: 'c' })
    const options = useSWR.mock.calls.at(-1)?.[2] as Record<string, unknown>
    const refreshInterval = options.refreshInterval
    expect(refreshInterval).toBe(0)
    expect(refreshInterval).not.toEqual(expect.any(Function))
  })

  it('allows explicit collection options without re-enabling polling or retry amplification', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useStats({ refreshInterval: 30_000, shouldRetryOnError: true, revalidateOnFocus: true } as never)
    const options = useSWR.mock.calls.at(-1)?.[2] as Record<string, unknown>
    expect(options.refreshInterval).toBe(0)
    expect(options.shouldRetryOnError).toBe(false)
    expect(options.revalidateOnFocus).toBe(false)
    expect(options.revalidateOnReconnect).toBe(false)
  })

  it('uses the canonical stats key for the omitted and explicit fourteen-day window', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useStats()
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/stats')
    useSWR.mockClear()
    api.useStats(14 as never)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/stats')
  })

  it.each([[7, '/api/v0/stats?window=7'], [30, '/api/v0/stats?window=30']] as const)(
    'includes selected stats window %s in one stable SWR key', async (days, expectedKey) => {
      const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
      api.useStats(days as never)
      const [key, , config] = useSWR.mock.calls.at(-1)!
      expect(key).toBe(expectedKey)
      expect((config as Record<string, unknown>).refreshInterval).toBe(0)
      expect((config as Record<string, unknown>).shouldRetryOnError).toBe(false)
    }
  )

  it("treats 'all' as a selected stats window and emits the canonical SWR key", async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useStats('all' as never)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/stats?window=all')
    expect(useSWR.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: 0, shouldRetryOnError: false })
  })

  it('uses canonical default fourteen-day model key while preserving explicit thirty-day key', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useModelStats()
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/model-stats')
    useSWR.mockClear()
    api.useModelStats(30 as never)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/model-stats?window=30')
  })

  it("treats 'all' as a selected model window instead of a config object", async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useModelStats('all' as never)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/model-stats?window=all')
    expect(useSWR.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: 0, shouldRetryOnError: false })
  })

  it('retains config-only overloads for stats and model stats', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    const config = { dedupingInterval: 2_000 }
    api.useStats(config as never)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/stats')
    expect(useSWR.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: 0, dedupingInterval: 2_000 })
    useSWR.mockClear()
    api.useModelStats(config as never)
    expect(useSWR.mock.calls.at(-1)?.[0]).toBe('/api/v0/model-stats')
  })

  it('passes a selected window through without polling or duplicate request configuration', async () => {
    const api = (await import('@/lib/api')) as Record<string, (...args: unknown[]) => unknown>
    api.useStats(7 as never)
    api.useModelStats(7 as never)
    expect(useSWR).toHaveBeenCalledTimes(2)
    for (const [, , config] of useSWR.mock.calls) {
      expect(config).toMatchObject({ refreshInterval: 0, shouldRetryOnError: false, dedupingInterval: 1_000 })
    }
  })
})
