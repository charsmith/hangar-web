import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const capability = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({
  useRuns: () => ({ data: { items: [], total: 0 }, isLoading: false }),
  useCharters: () => ({ data: { items: [] }, isLoading: false }),
}))
vi.mock('@/lib/runtime/charterBuilder', () => ({ getCharterBuilderCapability: capability }))
vi.mock('next/headers', () => ({ cookies: vi.fn(async () => new Map()) }))
vi.mock('@/components/runtime/CharterBuilderLaunch', () => ({ default: ({ capabilityAvailable }: { capabilityAvailable: boolean }) => <div data-testid="charter-builder-launch" data-capability={String(capabilityAvailable)} /> }))
// The real gate is an async Server Component. This resolved-result test double
// lets Testing Library exercise the page's nested Suspense boundary deterministically.
vi.mock('@/components/runtime/CharterBuilderLaunchGate', () => ({ default: () => {
  const result = capability() as { available: boolean }
  return result.available ? <div data-testid="charter-builder-launch" data-capability="true" /> : null
} }))

beforeEach(() => {
  capability.mockReset().mockReturnValue({ available: false, state: 'disabled' })
})

const never = new Promise<never>(() => undefined)
vi.mock('@/components/runs/RunsPageContent', () => ({
  default: () => { throw never },
}))

describe('server runs page boundary', () => {
  it('wraps the client content in Suspense and exposes an accessible skeleton fallback', async () => {
    capability.mockReturnValue({ available: false, state: 'disabled' })
    const page = await import('@/app/runs/page')
    const Page = page.default
    render(await Page())
    expect(screen.getByTestId('runs-page-skeleton')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /runs/i })).toBeInTheDocument()
  })

  it.each([
    ['disabled', false],
    ['unconfigured', false],
    ['unavailable', false],
    ['available', true],
  ] as const)('shows no running-team controls for %s and only inserts the safe sibling when available', async (state, available) => {
    capability.mockReturnValue({ available, state })
    const page = await import('@/app/runs/page')
    const Page = page.default
    render(await Page())
    await waitFor(() => {
      expect(capability).toHaveBeenCalled()
      if (available) expect(screen.getByTestId('charter-builder-launch')).toHaveAttribute('data-capability', 'true')
      else expect(screen.queryByTestId('charter-builder-launch')).not.toBeInTheDocument()
      expect(screen.queryByText(/running team|runner token|private runner/i)).not.toBeInTheDocument()
    })
  })
})
