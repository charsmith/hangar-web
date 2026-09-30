import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const swr = vi.hoisted(() => vi.fn())
vi.mock('swr', () => ({ default: swr }))
beforeEach(() => { vi.resetModules(); swr.mockReset().mockReturnValue({ data: undefined, error: undefined, isLoading: false }) })

describe('commit detail SWR activity policy', () => {
  it('polls an active commit detail at the run interval and completely stops refresh after completion', async () => {
    const { useCommitDetail, ACTIVE_POLL_INTERVAL_MS } = await import('@/lib/api')
    renderHook(() => useCommitDetail('team', 'run', 'a'.repeat(40), 0, true))
    expect(swr.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: ACTIVE_POLL_INTERVAL_MS, revalidateOnFocus: true, revalidateOnReconnect: true })
    renderHook(() => useCommitDetail('team', 'run', 'a'.repeat(40), 0, false))
    expect(swr.mock.calls.at(-1)?.[2]).toMatchObject({ refreshInterval: 0, revalidateOnFocus: false, revalidateOnReconnect: false, shouldRetryOnError: false, errorRetryInterval: 0 })
  })

  it('does not issue a detail request until a full SHA and worktree selection are available', async () => {
    const { useCommitDetail } = await import('@/lib/api')
    renderHook(() => useCommitDetail('team', 'run', 'short', 0, true))
    expect(swr).toHaveBeenCalledWith(null, expect.any(Function), expect.objectContaining({ refreshInterval: 5000 }))
  })
})
