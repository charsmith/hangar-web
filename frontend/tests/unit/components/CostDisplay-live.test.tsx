import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CostDisplay } from '@/components/ui/CostDisplay'

describe('live cost display', () => {
  it('labels an active amount as live cost so far', () => {
    render(<CostDisplay cost={1.25} live />)
    expect(screen.getByText(/live cost so far/i)).toBeInTheDocument()
    expect(screen.getByText(/\$1\.25/)).toBeInTheDocument()
  })

  it('does not show a fabricated zero amount when no live value exists', () => {
    render(<CostDisplay cost={0} live />)
    expect(screen.getByText(/live —/i)).toBeInTheDocument()
    expect(screen.queryByText('$0.00')).not.toBeInTheDocument()
  })
})
