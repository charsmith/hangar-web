import { vi, describe, it, expect, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import React from 'react'

// Hoist SWRConfig mock BEFORE any imports that use it
const { SWRConfig } = vi.hoisted(() => ({
  SWRConfig: vi.fn(({ children }: { children: React.ReactNode }) => children),
}))
vi.mock('swr', () => ({ SWRConfig }))

import { dequal } from 'dequal'
import { SWRProvider } from '@/lib/SWRProvider'

describe('SWRProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test A: SWRProvider passes compare: dequal to SWRConfig
  // FAILS now (no `compare` in value), PASSES after fix
  // ──────────────────────────────────────────────────────────────────────────
  it('passes compare: dequal to SWRConfig value (deep-equality comparator to prevent spurious re-renders)', () => {
    render(
      <SWRProvider>
        <span>child</span>
      </SWRProvider>
    )

    expect(SWRConfig).toHaveBeenCalledTimes(1)
    const value = (SWRConfig as ReturnType<typeof vi.fn>).mock.calls[0][0].value
    expect(value.compare).toBe(dequal)
  })

  // ──────────────────────────────────────────────────────────────────────────
  // Test B: SWRProvider passes revalidateOnFocus: false alongside compare
  // FAILS now (no `compare` in value), PASSES after fix
  // ──────────────────────────────────────────────────────────────────────────
  it('passes both revalidateOnFocus: false and compare: dequal in the same SWRConfig value', () => {
    render(
      <SWRProvider>
        <span>child</span>
      </SWRProvider>
    )

    expect(SWRConfig).toHaveBeenCalledTimes(1)
    const value = (SWRConfig as ReturnType<typeof vi.fn>).mock.calls[0][0].value
    expect(value.revalidateOnFocus).toBe(false)
    expect(value.compare).toBe(dequal)
  })

  it('disables global reconnect revalidation as well as focus revalidation', () => {
    render(<SWRProvider><span>child</span></SWRProvider>)
    const value = (SWRConfig as ReturnType<typeof vi.fn>).mock.calls[0][0].value
    expect(value.revalidateOnReconnect).toBe(false)
  })

  it('disables global automatic retries so collection hooks cannot amplify refresh traffic', () => {
    render(<SWRProvider><span>child</span></SWRProvider>)
    const value = (SWRConfig as ReturnType<typeof vi.fn>).mock.calls[0][0].value
    expect(value.shouldRetryOnError).toBe(false)
  })

  it('leaves per-run hooks able to override the global retry contract explicitly', () => {
    render(<SWRProvider><span>child</span></SWRProvider>)
    const value = (SWRConfig as ReturnType<typeof vi.fn>).mock.calls[0][0].value
    expect(value.shouldRetryOnError).toBe(false)
    // SWR merges hook-level options over this provider value; this assertion documents
    // that the provider does not install a retry function that would defeat overrides.
    expect(value.shouldRetryOnError).not.toEqual(expect.any(Function))
  })
})
