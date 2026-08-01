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

  it('parses a JSON error body once, keeps it typed, and uses only its concise message', async () => {
    const api = await import('@/lib/api')
    api.useCommitDetail('charter', 'run', 'a'.repeat(40), 0)
    const fetcher = useSWR.mock.calls.at(-1)?.[1] as (url: string) => Promise<unknown>
    const body = { message: 'Diff unavailable', state: 'worktree-unavailable', worktreeIndex: 2, pathDiagnostics: { path: { value: null, reason: 'untrusted' } } }
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 503, headers: { 'content-type': 'application/json' } }))
    const error = await fetcher('/detail').catch((value: unknown) => value)
    expect(error).toMatchObject({ name: 'ApiError', status: 503, message: 'Diff unavailable', body })
    expect((error as Error).message).not.toContain(JSON.stringify(body))
  })

  it('falls back safely for malformed JSON and plain-text non-2xx responses', async () => {
    const api = await import('@/lib/api')
    api.useCommitDetail('charter', 'run', 'a'.repeat(40), 0)
    const fetcher = useSWR.mock.calls.at(-1)?.[1] as (url: string) => Promise<unknown>
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{not-json', { status: 502, headers: { 'content-type': 'application/json' } }))
    const malformed = await fetcher('/malformed').catch((value: unknown) => value)
    expect(malformed).toMatchObject({ name: 'ApiError', status: 502 })
    expect((malformed as Error).message).not.toContain('{not-json')
    vi.mocked(fetch).mockResolvedValueOnce(new Response('plain failure', { status: 500 }))
    const plain = await fetcher('/plain').catch((value: unknown) => value)
    expect(plain).toMatchObject({ name: 'ApiError', status: 500, body: 'plain failure' })
    expect((plain as Error).message).not.toContain(JSON.stringify('plain failure'))
  })
})
