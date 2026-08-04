import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import React from 'react'

// Hoist mocks BEFORE any imports that use them
const { useSWRConfig, useStats } = vi.hoisted(() => ({
  useSWRConfig: vi.fn(),
  useStats:     vi.fn(),
}))
vi.mock('swr', () => ({ useSWRConfig }))
vi.mock('@/lib/api', () => ({ useStats }))

import { RefreshProvider, useRefreshInterval } from '@/lib/RefreshProvider'

const IDLE_MS   = 30_000
const ACTIVE_MS =  5_000

// Helper consumer for useRefreshInterval hook
function Consumer() {
  const { intervalMs } = useRefreshInterval()
  return <div data-testid="interval">{intervalMs}</div>
}

describe('RefreshProvider', () => {
  let mockMutate: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.useFakeTimers()
    mockMutate = vi.fn()
    useSWRConfig.mockReturnValue({ mutate: mockMutate })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 1: renders children without crashing when activeRuns is undefined
  // ──────────────────────────────────────────────────────────────────────────
  it('renders children without crashing when activeRuns is undefined (stats not loaded yet)', () => {
    useStats.mockReturnValue({ data: undefined })

    const { getByText } = render(
      <RefreshProvider>
        <span>hello child</span>
      </RefreshProvider>
    )

    expect(getByText('hello child')).toBeTruthy()
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 2: uses IDLE_MS when activeRuns === 0
  // ──────────────────────────────────────────────────────────────────────────
  it('uses IDLE_MS (30_000) as the interval when stats.activeRuns === 0', () => {
    useStats.mockReturnValue({ data: { activeRuns: 0 } })

    render(<RefreshProvider><span /></RefreshProvider>)

    // Should NOT tick before IDLE_MS
    act(() => { vi.advanceTimersByTime(IDLE_MS - 1) })
    expect(mockMutate).not.toHaveBeenCalled()

    // Should tick at exactly IDLE_MS
    act(() => { vi.advanceTimersByTime(1) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 3: uses ACTIVE_MS when activeRuns > 0
  // ──────────────────────────────────────────────────────────────────────────
  it('uses ACTIVE_MS (5_000) as the interval when stats.activeRuns > 0', () => {
    useStats.mockReturnValue({ data: { activeRuns: 2 } })

    render(<RefreshProvider><span /></RefreshProvider>)

    // Should NOT tick before ACTIVE_MS
    act(() => { vi.advanceTimersByTime(ACTIVE_MS - 1) })
    expect(mockMutate).not.toHaveBeenCalled()

    // Should tick at exactly ACTIVE_MS
    act(() => { vi.advanceTimersByTime(1) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 4: switches from IDLE_MS to ACTIVE_MS when activeRuns goes 0 → 1
  // ──────────────────────────────────────────────────────────────────────────
  it('switches from IDLE_MS to ACTIVE_MS when activeRuns transitions from 0 to 1', () => {
    useStats.mockReturnValue({ data: { activeRuns: 0 } })

    const { rerender } = render(<RefreshProvider><span /></RefreshProvider>)

    // Advance almost to idle tick — no ticks yet
    act(() => { vi.advanceTimersByTime(IDLE_MS - 1) })
    expect(mockMutate).not.toHaveBeenCalled()

    // Transition to active
    useStats.mockReturnValue({ data: { activeRuns: 1 } })
    rerender(<RefreshProvider><span /></RefreshProvider>)

    // Advance ACTIVE_MS — should fire at active rate
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 5: switches from ACTIVE_MS back to IDLE_MS when activeRuns goes 1 → 0
  // ──────────────────────────────────────────────────────────────────────────
  it('switches from ACTIVE_MS back to IDLE_MS when activeRuns transitions from 1 to 0', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    const { rerender } = render(<RefreshProvider><span /></RefreshProvider>)

    // One active tick
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    expect(mockMutate).toHaveBeenCalledTimes(1)

    // Transition to idle — reset call count tracking
    mockMutate.mockClear()
    useStats.mockReturnValue({ data: { activeRuns: 0 } })
    rerender(<RefreshProvider><span /></RefreshProvider>)

    // Advance less than IDLE_MS — should NOT fire
    act(() => { vi.advanceTimersByTime(IDLE_MS - 1) })
    expect(mockMutate).not.toHaveBeenCalled()

    // Complete IDLE_MS — should fire once
    act(() => { vi.advanceTimersByTime(1) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 6: calls mutate on each interval tick
  // ──────────────────────────────────────────────────────────────────────────
  it('calls mutate on each interval tick', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    render(<RefreshProvider><span /></RefreshProvider>)

    act(() => { vi.advanceTimersByTime(ACTIVE_MS * 3) })
    expect(mockMutate).toHaveBeenCalledTimes(3)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Tests 7-10: mutate filter predicate behaviour
  // ──────────────────────────────────────────────────────────────────────────
  it('does NOT pass keys matching \'/session\' through the mutate filter', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })

    const [filterFn] = mockMutate.mock.calls[0]
    expect(filterFn('/api/v0/runs/my-charter/abc123/session')).toBe(false)
  })

  it('does NOT pass keys matching \'/session/blackboard\' through the mutate filter', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })

    const [filterFn] = mockMutate.mock.calls[0]
    expect(filterFn('/api/v0/runs/my-charter/abc123/session/blackboard')).toBe(false)
  })

  it('does NOT pass keys matching \'/session/info\' through the mutate filter', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })

    const [filterFn] = mockMutate.mock.calls[0]
    expect(filterFn('/api/v0/runs/my-charter/abc123/session/info')).toBe(false)
  })

  it('DOES pass keys like \'/api/v0/stats\', \'/api/v0/runs\', \'/api/v0/charters\' through the mutate filter', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })

    const [filterFn] = mockMutate.mock.calls[0]
    expect(filterFn('/api/v0/stats')).toBe(true)
    expect(filterFn('/api/v0/runs')).toBe(true)
    expect(filterFn('/api/v0/runs?page=1')).toBe(true)
    expect(filterFn('/api/v0/charters')).toBe(true)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 11: clears previous interval when intervalMs changes (no stale ticks)
  // ──────────────────────────────────────────────────────────────────────────
  it('clears the previous interval when intervalMs changes (no stale ticks after switch)', () => {
    useStats.mockReturnValue({ data: { activeRuns: 0 } })

    const { rerender } = render(<RefreshProvider><span /></RefreshProvider>)

    // Switch to active immediately — old 30s timer must be cleared
    useStats.mockReturnValue({ data: { activeRuns: 1 } })
    rerender(<RefreshProvider><span /></RefreshProvider>)

    // Advance 30s — if old idle interval still exists it would have fired by now
    // But only ACTIVE_MS ticks (6 of them) should have fired, not a bonus idle tick
    act(() => { vi.advanceTimersByTime(IDLE_MS) })
    const expectedTicks = Math.floor(IDLE_MS / ACTIVE_MS) // 6
    expect(mockMutate).toHaveBeenCalledTimes(expectedTicks)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 12: clears interval on unmount (no ticks fire after unmount)
  // ──────────────────────────────────────────────────────────────────────────
  it('clears the interval on component unmount (no ticks fire after unmount)', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    const { unmount } = render(<RefreshProvider><span /></RefreshProvider>)

    // One tick fires
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    expect(mockMutate).toHaveBeenCalledTimes(1)

    // Unmount — interval must be cleared
    unmount()
    mockMutate.mockClear()

    // No further ticks should fire
    act(() => { vi.advanceTimersByTime(ACTIVE_MS * 5) })
    expect(mockMutate).not.toHaveBeenCalled()
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 13: useRefreshInterval returns { intervalMs: 30_000 } when idle
  // ──────────────────────────────────────────────────────────────────────────
  it('useRefreshInterval() returns { intervalMs: 30_000 } when idle (activeRuns === 0)', () => {
    useStats.mockReturnValue({ data: { activeRuns: 0 } })

    const { getByTestId } = render(
      <RefreshProvider>
        <Consumer />
      </RefreshProvider>
    )

    expect(getByTestId('interval').textContent).toBe(String(IDLE_MS))
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 14: useRefreshInterval returns { intervalMs: 5_000 } when active
  // ──────────────────────────────────────────────────────────────────────────
  it('useRefreshInterval() returns { intervalMs: 5_000 } when active (activeRuns > 0)', () => {
    useStats.mockReturnValue({ data: { activeRuns: 2 } })

    const { getByTestId } = render(
      <RefreshProvider>
        <Consumer />
      </RefreshProvider>
    )

    expect(getByTestId('interval').textContent).toBe(String(ACTIVE_MS))
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test 15 (NEW): mutate is called with { revalidate: true, populateCache: false }
  // FAILS now (current code passes { revalidate: true } without populateCache: false)
  // PASSES after fix adds populateCache: false to the mutate options
  // ──────────────────────────────────────────────────────────────────────────
  it('calls mutate with { revalidate: true, populateCache: false } to prevent full-screen skeleton flash on refresh', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })

    render(<RefreshProvider><span /></RefreshProvider>)

    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })

    expect(mockMutate).toHaveBeenCalledTimes(1)
    // Third argument to mutate is the options object
    const mutateOptions = mockMutate.mock.calls[0][2]
    expect(mutateOptions).toEqual({ revalidate: true, populateCache: false })
  })

  it('refreshes only exact same-origin collection endpoints and accepts their query strings', () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })
    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    const [filterFn] = mockMutate.mock.calls[0]
    for (const key of ['/api/v0/stats', '/api/v0/model-stats', '/api/v0/runs', '/api/v0/runs?status=running', '/api/v0/charters', '/api/v0/charters?page=2']) expect(filterFn(key)).toBe(true)
    for (const key of [
      'https://evil.example/api/v0/runs', '//evil.example/api/v0/runs', 'javascript:/api/v0/runs',
      '/api/v0/runs/c/r/commits', '/api/v0/runs/c/r/session', '/api/v0/stats/extra', '/api/v0/model-stats/extra',
      '/api/v0/runs-extra', '/api/v0/charters-extra', 'not-a-key',
    ]) expect(filterFn(key)).toBe(false)
  })

  it('suppresses overlapping collection refreshes while the previous mutate promise is pending', async () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })
    let resolve!: () => void
    const pending = new Promise<void>((r) => { resolve = r })
    mockMutate.mockReturnValue(pending)
    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS * 3) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
    await act(async () => { resolve(); await pending })
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    expect(mockMutate).toHaveBeenCalledTimes(2)
  })

  it('clears the in-flight guard when mutate rejects and retries at the next cadence', async () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })
    let reject!: (reason?: unknown) => void
    const pending = new Promise<void>((_, r) => { reject = r })
    mockMutate.mockReturnValueOnce(pending).mockReturnValueOnce(Promise.resolve())
    render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
    await act(async () => { reject(new Error('temporary failure')); await expect(pending).rejects.toThrow('temporary failure') })
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    expect(mockMutate).toHaveBeenCalledTimes(2)
  })

  it('does not refresh after unmount even when a prior collection request resolves later', async () => {
    useStats.mockReturnValue({ data: { activeRuns: 1 } })
    let resolve!: () => void
    const pending = new Promise<void>((r) => { resolve = r })
    mockMutate.mockReturnValue(pending)
    const { unmount } = render(<RefreshProvider><span /></RefreshProvider>)
    act(() => { vi.advanceTimersByTime(ACTIVE_MS) })
    unmount()
    await act(async () => { resolve(); await pending })
    act(() => { vi.advanceTimersByTime(ACTIVE_MS * 3) })
    expect(mockMutate).toHaveBeenCalledTimes(1)
  })
})
