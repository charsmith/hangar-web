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
})
