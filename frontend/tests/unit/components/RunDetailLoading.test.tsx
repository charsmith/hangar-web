import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import RunDetailLoading from '@/app/runs/[charter]/[run_id]/loading'

describe('RunDetailLoading', () => {
  it('renders without crashing', () => {
    expect(() => render(<RunDetailLoading />)).not.toThrow()
  })

  it('renders skeleton elements (animate-pulse divs are present)', () => {
    const { container } = render(<RunDetailLoading />)
    const skeletons = container.querySelectorAll('.animate-pulse')
    expect(skeletons.length).toBeGreaterThan(0)
  })
})
