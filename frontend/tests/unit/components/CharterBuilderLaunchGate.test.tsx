import React from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  getRuntimeConfig: vi.fn(),
  getCapability: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: mocks.cookies }))
vi.mock('@/lib/runtime/charterBuilder', () => ({
  getRuntimeConfig: mocks.getRuntimeConfig,
  getCharterBuilderCapability: mocks.getCapability,
}))
vi.mock('@/components/runtime/CharterBuilderLaunch', () => ({
  default: ({ capabilityAvailable }: { capabilityAvailable: boolean }) => <div data-testid="safe-launch-child" data-capability={String(capabilityAvailable)} />,
}))

beforeEach(() => {
  vi.resetModules()
  vi.restoreAllMocks()
  mocks.cookies.mockReset().mockResolvedValue({ toString: () => 'hangar_operator_session=signed' })
  mocks.getRuntimeConfig.mockReset().mockReturnValue({ state: 'configured' })
  mocks.getCapability.mockReset().mockResolvedValue({ available: false, state: 'unavailable' })
})

describe('CharterBuilderLaunchGate server capability boundary', () => {
  it('renders the safe client child when configured capability is available', async () => {
    mocks.getCapability.mockResolvedValue({ available: true, state: 'available' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    const result = await Gate()
    render(result)
    expect(screen.getByTestId('safe-launch-child')).toHaveAttribute('data-capability', 'true')
    expect(mocks.cookies).toHaveBeenCalledTimes(1)
    expect(mocks.getCapability).toHaveBeenCalledWith(expect.any(Request))
  })

  it('returns null when configured capability is unavailable', async () => {
    mocks.getCapability.mockResolvedValue({ available: false, state: 'unavailable' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.cookies).toHaveBeenCalledTimes(1)
  })

  it('returns null when configured capability has no operator session', async () => {
    mocks.cookies.mockResolvedValue({ toString: () => '' })
    mocks.getCapability.mockResolvedValue({ available: false, state: 'unconfigured' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).toHaveBeenCalledWith(expect.any(Request))
  })

  it('takes the synchronous disabled fast path without reading cookies', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'disabled' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(Gate()).toBeNull()
    expect(mocks.cookies).not.toHaveBeenCalled()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })
})
