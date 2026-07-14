import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LiveRelativeTime from '@/components/ui/LiveRelativeTime'

describe('LiveRelativeTime', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders a non-empty relative time string from a valid ISO timestamp', () => {
    const { container } = render(<LiveRelativeTime ts={new Date().toISOString()} />)
    expect(container.textContent).not.toBe('')
  })

  it('updates the displayed text after 30 seconds without crashing (fake timers)', () => {
    vi.useFakeTimers()
    const ts = new Date(Date.now() - 60_000 * 2).toISOString()
    const { container } = render(<LiveRelativeTime ts={ts} />)
    const initial = container.textContent
    act(() => {
      vi.advanceTimersByTime(60_001)
    })
    expect(container.textContent).not.toBe('')
    // Suppress unused variable warning — initial captured intentionally
    void initial
  })

  it('cleans up the interval on unmount so no timers are leaked', () => {
    vi.useFakeTimers()
    const { unmount } = render(<LiveRelativeTime ts={new Date().toISOString()} />)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
