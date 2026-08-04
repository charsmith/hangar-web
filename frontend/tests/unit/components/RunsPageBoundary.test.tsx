import React from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api', () => ({
  useRuns: () => ({ data: { items: [], total: 0 }, isLoading: false }),
  useCharters: () => ({ data: { items: [] }, isLoading: false }),
}))

const never = new Promise<never>(() => undefined)
vi.mock('@/components/runs/RunsPageContent', () => ({
  default: () => { throw never },
}))

describe('server runs page boundary', () => {
  it('wraps the client content in Suspense and exposes an accessible skeleton fallback', async () => {
    const page = await import('@/app/runs/page')
    const Page = page.default
    render(<Page />)
    expect(screen.getByTestId('runs-page-skeleton')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /runs/i })).toBeInTheDocument()
  })
})
