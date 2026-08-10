/**
 * Tests for LiveDurationDisplay component.
 * RED phase — the component does not exist yet at src/components/ui/LiveDurationDisplay.tsx
 */
import React from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LiveDurationDisplay } from '@/components/ui/LiveDurationDisplay'

describe('LiveDurationDisplay', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  // L1: renders elapsed time as human-readable string
  it('renders elapsed time as human-readable string', () => {
    // startedAt is 65 seconds ago → should show "1m" or "1m 5s"
    const startedAt = new Date(Date.now() - 65_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} />)
    expect(screen.getByText(/1m/)).toBeInTheDocument()
  })

  // L2: shows ETA label when remainingMs > 0
  it('shows ETA label when remainingMs > 0', () => {
    const startedAt = new Date(Date.now() - 10_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} remainingMs={120_000} />)
    // should show "~" or "left" to indicate remaining time
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/~|left/)
  })

  // L3: shows "finishing…" when remainingMs is 0
  it('shows "finishing…" when remainingMs is 0', () => {
    const startedAt = new Date(Date.now() - 10_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} remainingMs={0} />)
    expect(screen.getByText(/finishing…/)).toBeInTheDocument()
  })

  // L4: shows no ETA when remainingMs is null
  it('shows no ETA when remainingMs is null', () => {
    const startedAt = new Date(Date.now() - 10_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} remainingMs={null} />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/left/)
    expect(text).not.toMatch(/finishing/)
  })

  // L5: shows no ETA when remainingMs is undefined
  it('shows no ETA when remainingMs is undefined', () => {
    const startedAt = new Date(Date.now() - 10_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} remainingMs={undefined} />)
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/left/)
    expect(text).not.toMatch(/finishing/)
  })

  // L6: ticks elapsed time every second
  it('ticks elapsed time every second', () => {
    vi.useFakeTimers()
    // startedAt is 10 seconds ago
    const now = Date.now()
    vi.setSystemTime(now)
    const startedAt = new Date(now - 10_000).toISOString()
    const { container } = render(<LiveDurationDisplay startedAt={startedAt} />)
    const initial = container.textContent

    // Advance 5 seconds — elapsed should increase from ~10s to ~15s
    act(() => {
      vi.advanceTimersByTime(5_000)
    })

    const updated = container.textContent
    // The displayed value must have changed (elapsed ticked forward)
    expect(updated).not.toBe(initial)
  })

  it.each(['not-a-date', '', '2026-02-30T00:00:00Z'])('renders a safe placeholder for invalid start %s', (startedAt) => {
    render(<LiveDurationDisplay startedAt={startedAt} remainingMs={Number.NaN} />)
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|Invalid Date/)
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])('suppresses invalid ETA value %s', (remainingMs) => {
    const startedAt = new Date(Date.now() - 1_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} remainingMs={remainingMs} />)
    expect(document.body.textContent).not.toMatch(/left|finishing|NaN|Infinity/)
  })

  // L7: clears interval on unmount
  it('clears interval on unmount', () => {
    vi.useFakeTimers()
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval')
    const startedAt = new Date(Date.now() - 5_000).toISOString()
    const { unmount } = render(<LiveDurationDisplay startedAt={startedAt} />)

    unmount()

    expect(clearIntervalSpy).toHaveBeenCalled()
  })

  it('renders live wall time together with API processing and idle estimates', () => {
    const startedAt = new Date(Date.now() - 65_000).toISOString()
    render(<LiveDurationDisplay startedAt={startedAt} breakdown={{
      wallClockMs: 60_000,
      processingMs: 20_000,
      idleMs: 40_000,
      wallClockQuality: 'heuristic',
      processingQuality: 'heuristic',
      idleQuality: 'heuristic',
      wallClockSource: 'manifest',
      processingSource: 'task-ledger',
      idleSource: 'task-ledger',
    }} />)
    expect(screen.getByText(/Live estimate/i)).toBeInTheDocument()
    expect(screen.getByText(/Active processing: 20s \(estimated\)/i)).toBeInTheDocument()
    expect(screen.getByText(/Idle: 40s \(estimated\)/i)).toBeInTheDocument()
  })

  it('keeps unavailable processing and idle explicit while retaining ETA and accessible description', () => {
    const startedAt = new Date(Date.now() - 10_000).toISOString()
    render(<LiveDurationDisplay
      startedAt={startedAt}
      remainingMs={120_000}
      descriptionId="live-duration-c-r"
      breakdown={{
        wallClockMs: 10_000, processingMs: null, idleMs: null,
        wallClockQuality: 'heuristic', processingQuality: 'unavailable', idleQuality: 'unavailable',
        wallClockSource: 'manifest', processingSource: 'none', idleSource: 'none',
      }}
    />)
    expect(screen.getByText(/~2m left/i)).toBeInTheDocument()
    expect(screen.getAllByText(/unavailable/i)).toHaveLength(2)
    expect(screen.getByLabelText('Run duration breakdown')).toHaveAttribute('id', 'live-duration-c-r')
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|Invalid Date/)
  })
})
