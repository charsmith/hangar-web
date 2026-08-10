import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DurationDisplay } from '@/components/ui/DurationDisplay'

describe('DurationDisplay', () => {
  it('formats a valid positive duration', () => {
    render(<DurationDisplay durationMs={95_000} />)
    expect(screen.getByText('1m 35s')).toBeInTheDocument()
  })

  it.each([undefined, null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1])(
    'renders a placeholder instead of invalid duration %s',
    (durationMs) => {
      render(<DurationDisplay durationMs={durationMs as number | undefined} />)
      expect(document.body.textContent).not.toMatch(/NaN|Infinity|Invalid Date/)
      expect(screen.getByText('—')).toBeInTheDocument()
    },
  )

  it('renders wall, active processing, and idle values with quality labels', () => {
    render(<DurationDisplay durationMs={300_000} breakdown={{
      wallClockMs: 300_000,
      processingMs: 120_000,
      idleMs: 180_000,
      wallClockQuality: 'exact',
      processingQuality: 'heuristic',
      idleQuality: 'heuristic',
      wallClockSource: 'manifest',
      processingSource: 'task-ledger',
      idleSource: 'task-ledger',
    }} />)
    expect(screen.getByText(/Total wall-clock: 5m/i)).toBeInTheDocument()
    expect(screen.getByText(/Active processing: 2m \(estimated\)/i)).toBeInTheDocument()
    expect(screen.getByText(/Idle: 3m \(estimated\)/i)).toBeInTheDocument()
    expect(screen.getByRole('definition', { name: /total wall-clock/i })).toBeInTheDocument()
  })

  it('labels unavailable breakdown metrics without emitting invalid numbers', () => {
    render(<DurationDisplay breakdown={{
      wallClockMs: null, processingMs: null, idleMs: null,
      wallClockQuality: 'unavailable', processingQuality: 'unavailable', idleQuality: 'unavailable',
      wallClockSource: 'none', processingSource: 'none', idleSource: 'none',
    }} />)
    expect(screen.getAllByText(/unavailable/i)).toHaveLength(3)
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|Invalid Date/)
  })

  it('uses a supplied accessible description id and exposes semantic breakdown markup', () => {
    render(<DurationDisplay durationMs={5_000} descriptionId="duration-c-r" />)
    const region = screen.getByLabelText('Run duration breakdown')
    expect(region).toHaveAttribute('id', 'duration-c-r')
    expect(document.querySelector('[aria-describedby="duration-c-r"]')).toBeInTheDocument()
    expect(screen.getByText('Total wall-clock')).toBeInTheDocument()
  })

  it('generates unique accessible descriptions for repeated displays', () => {
    render(<><DurationDisplay durationMs={1_000} /><DurationDisplay durationMs={2_000} /></>)
    const descriptions = screen.getAllByLabelText('Run duration breakdown')
    expect(new Set(descriptions.map((element) => element.id)).size).toBe(2)
    const owners = Array.from(document.querySelectorAll('[aria-describedby]'))
    expect(owners).toHaveLength(2)
    for (const owner of owners) {
      const describedId = owner.getAttribute('aria-describedby')
      expect(describedId).toBeTruthy()
      expect(document.getElementById(describedId!)).toHaveTextContent(/Total wall-clock|unavailable/)
    }
  })
})
