/**
 * Tests for RunProgressBar component from @/components/runs/RunProgressBar.
 *
 * RED phase — the component does not exist yet; tests fail with "module not found".
 */
import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, it, expect } from 'vitest'
import { RunProgressBar } from '@/components/runs/RunProgressBar'

// ─── tests ──────────────────────────────────────────────────────────────────

describe('RunProgressBar', () => {
  it('renders without crashing when given done=1, total=3', () => {
    expect(() => render(<RunProgressBar done={1} total={3} />)).not.toThrow()
  })

  it('renders a progressbar element with role="progressbar"', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
  })

  it('aria-valuenow equals Math.round((done/total)*100) — for done=1, total=3, expect 33', () => {
    render(<RunProgressBar done={1} total={3} />)
    const bar = screen.getByRole('progressbar')
    expect(Number(bar.getAttribute('aria-valuenow'))).toBe(33)
  })

  it('aria-valuemin is 0', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemin')).toBe('0')
  })

  it('aria-valuemax is 100', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuemax')).toBe('100')
  })

  it('shows "1 / 3 steps" label', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.getByText(/1 \/ 3 steps/i)).toBeInTheDocument()
  })

  it('progress bar fill width style is "33%" for done=1, total=3', () => {
    render(<RunProgressBar done={1} total={3} />)
    // The inner fill div should have a width style of 33%
    const bar = screen.getByRole('progressbar')
    // Find the inner div that represents the fill
    const fill = bar.querySelector('div')
    expect(fill).not.toBeNull()
    expect(fill?.style.width).toBe('33%')
  })

  it('shows "~2m remaining" when eta.remainingMs = 120000', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 120_000 }} />)
    expect(screen.getByText(/~2m remaining/i)).toBeInTheDocument()
  })

  it('omits ETA text when no eta prop is passed', () => {
    render(<RunProgressBar done={1} total={3} />)
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('omits ETA text when eta.remainingMs = 0', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 0 }} />)
    expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument()
  })

  it('returns null (renders nothing) when total = 0', () => {
    const { container } = render(<RunProgressBar done={0} total={0} />)
    expect(container.firstChild).toBeNull()
  })

  it('ETA label shows "~5m remaining" for exactly 300000ms', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 300_000 }} />)
    expect(screen.getByText(/~5m remaining/i)).toBeInTheDocument()
  })

  it('ETA label rounds up: 300001ms → "~6m remaining"', () => {
    render(<RunProgressBar done={1} total={3} eta={{ remainingMs: 300_001 }} />)
    expect(screen.getByText(/~6m remaining/i)).toBeInTheDocument()
  })
})
