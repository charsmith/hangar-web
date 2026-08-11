import React from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  headers: vi.fn(),
  getRuntimeConfig: vi.fn(),
  getCapability: vi.fn(),
  canRenderNavigation: vi.fn(),
  canBootstrap: vi.fn(),
  hasValidSession: vi.fn(),
}))
vi.mock('next/headers', () => ({ cookies: mocks.cookies, headers: mocks.headers }))
vi.mock('@/lib/runtime/charterBuilder', () => ({
  getRuntimeConfig: mocks.getRuntimeConfig,
  getCharterBuilderCapability: mocks.getCapability,
  canRenderDevBootstrapNavigation: mocks.canRenderNavigation,
  canBootstrapDevOperatorSession: mocks.canBootstrap,
  hasValidOperatorSession: mocks.hasValidSession,
}))
vi.mock('@/components/runtime/CharterBuilderLaunch', () => ({
  default: ({ capabilityAvailable }: { capabilityAvailable: boolean }) => <div data-testid="safe-launch-child" data-capability={String(capabilityAvailable)} />,
}))

beforeEach(() => {
  vi.resetModules()
  vi.restoreAllMocks()
  mocks.cookies.mockReset().mockResolvedValue({ toString: () => 'hangar_operator_session=signed' })
  mocks.headers.mockReset().mockResolvedValue({ get: (name: string) => ({ host: 'localhost:3100', origin: 'http://localhost:3100', referer: 'http://localhost:3100/', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', 'sec-fetch-site': 'same-origin' }[name.toLowerCase()] ?? null) })
  mocks.getRuntimeConfig.mockReset().mockReturnValue({ state: 'configured', mode: 'dev', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: true })
  mocks.getCapability.mockReset().mockResolvedValue({ available: false, state: 'unavailable' })
  mocks.canRenderNavigation.mockReset().mockReturnValue(true)
  mocks.canBootstrap.mockReset().mockReturnValue(true)
  mocks.hasValidSession.mockReset().mockReturnValue(true)
})

describe('CharterBuilderLaunchGate server capability boundary', () => {
  it('rejects a malformed Referer while preserving same-origin header fallback behavior', async () => {
    const { sameOriginHeaders } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(sameOriginHeaders(new Request('http://localhost:3100/', { headers: { referer: 'not a URL' } }), 'http://localhost:3100')).toBe(false)
    expect(sameOriginHeaders(new Request('http://localhost:3100/', { headers: { origin: 'https://evil.example' } }), 'http://localhost:3100')).toBe(false)
    expect(sameOriginHeaders(new Request('http://localhost:3100/'), 'http://localhost:3100')).toBe(true)
  })

  it('renders an inert safe client boundary for configured local dev without probing', async () => {
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    const result = await Gate()
    render(result)
    expect(screen.getByTestId('safe-launch-child')).toHaveAttribute('data-capability', 'true')
    expect(mocks.cookies).not.toHaveBeenCalled()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('preserves the exact localhost:4000 dev boundary without a Server Component capability probe', async () => {
    mocks.headers.mockResolvedValue({ get: (name: string) => ({ host: 'localhost:4000', origin: 'http://localhost:4000', referer: 'http://localhost:4000/', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }[name.toLowerCase()] ?? null) })
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'dev', publicOrigin: 'http://localhost:4000', devOperatorBootstrap: true })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    render(await Gate())
    expect(screen.getByTestId('safe-launch-child')).toHaveAttribute('data-capability', 'true')
    expect(mocks.getCapability).not.toHaveBeenCalled()
    expect(mocks.cookies).not.toHaveBeenCalled()
  })

  it('returns null when an authenticated operator capability is unavailable', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'operator', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: false })
    mocks.getCapability.mockResolvedValue({ available: false, state: 'unavailable' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.cookies).toHaveBeenCalledTimes(1)
  })

  it('returns null when configured operator capability has no operator session', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'operator', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: false })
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

  it('screens forwarded identity and does not copy it into any gate request', async () => {
    mocks.headers.mockResolvedValue({ get: (name: string) => ({ host: 'localhost:3100', origin: 'http://localhost:3100', referer: 'http://localhost:3100/', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }[name.toLowerCase()] ?? null) })
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'dev', publicOrigin: 'http://configured.example:9999', devOperatorBootstrap: true })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('does not emit controls for an actual unsafe Host even when forwarded headers claim localhost', async () => {
    mocks.headers.mockResolvedValue({ get: (name: string) => ({ host: 'localhost.evil.example:3100', 'x-forwarded-host': 'localhost:3100', 'x-forwarded-proto': 'http', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }[name.toLowerCase()] ?? null) })
    mocks.canRenderNavigation.mockImplementation((request: Request) => new URL(request.url).hostname === 'localhost')
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it.each(['x-forwarded-host', 'x-forwarded-proto', 'forwarded'])('rejects local dev gate on any present %s header, including empty values', async (headerName) => {
    mocks.headers.mockResolvedValue({ get: (name: string) => ({ host: 'localhost:3100', [headerName]: '' }[name.toLowerCase()] ?? null) })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it.each([
    ['disabled', { state: 'disabled' }],
    ['unconfigured', { state: 'unconfigured' }],
  ])('does not emit controls when runtime is %s', async (_label, config) => {
    mocks.getRuntimeConfig.mockReturnValue(config)
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.headers).not.toHaveBeenCalled()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('emits the launch client boundary only for available operator capability', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'operator', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: false })
    mocks.getCapability.mockResolvedValue({ available: false, state: 'unavailable' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    mocks.getCapability.mockResolvedValue({ available: true, state: 'available' })
    vi.resetModules()
    const { default: AvailableGate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    render(await AvailableGate())
    expect(screen.getByTestId('safe-launch-child')).toHaveAttribute('data-capability', 'true')
  })

  it.each([
    ['operator mode', { state: 'configured', mode: 'operator', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: false }],
    ['dev mode with bootstrap disabled', { state: 'configured', mode: 'dev', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: false }],
  ])('does not let an anonymous %s top-level navigation probe the runner', async (_label, config) => {
    mocks.getRuntimeConfig.mockReturnValue(config)
    mocks.hasValidSession.mockReturnValue(false)
    mocks.getCapability.mockResolvedValue({ available: true, state: 'available' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.hasValidSession).toHaveBeenCalledWith(expect.any(Request), config)
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('fails closed when the incoming Host header is missing', async () => {
    mocks.headers.mockResolvedValue({ get: () => null })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('fails closed when the incoming Host cannot form a trustworthy URL', async () => {
    mocks.headers.mockResolvedValue({ get: (name: string) => name.toLowerCase() === 'host' ? 'invalid host' : null })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it.each(['localhost\\evil:3100', 'user@localhost:3100', '[::1'])('rejects Host syntax that cannot safely form the gate URL: %s', async (host) => {
    mocks.headers.mockResolvedValue({ get: (name: string) => name.toLowerCase() === 'host' ? host : null })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('fails closed when the configured public origin is malformed', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'dev', publicOrigin: 'not a URL', devOperatorBootstrap: true })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('renders the configured local dev boundary without navigation metadata', async () => {
    mocks.canRenderNavigation.mockReturnValue(false)
    mocks.headers.mockResolvedValue({ get: (name: string) => ({ host: 'localhost:3100' }[name.toLowerCase()] ?? null) })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    render(await Gate())
    expect(screen.getByTestId('safe-launch-child')).toHaveAttribute('data-capability', 'true')
    expect(mocks.canRenderNavigation).not.toHaveBeenCalled()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('requires the configured origin for authenticated non-bootstrap operator navigation', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'operator', publicOrigin: 'http://configured.example:9999', devOperatorBootstrap: false })
    mocks.hasValidSession.mockReturnValue(true)
    mocks.getCapability.mockResolvedValue({ available: true, state: 'available' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    expect(await Gate()).toBeNull()
    expect(mocks.getCapability).not.toHaveBeenCalled()
  })

  it('allows an authenticated operator navigation to reach capability probing', async () => {
    mocks.getRuntimeConfig.mockReturnValue({ state: 'configured', mode: 'operator', publicOrigin: 'http://localhost:3100', devOperatorBootstrap: false })
    mocks.hasValidSession.mockReturnValue(true)
    mocks.getCapability.mockResolvedValue({ available: true, state: 'available' })
    const { default: Gate } = await import('@/components/runtime/CharterBuilderLaunchGate')
    render(await Gate())
    expect(screen.getByTestId('safe-launch-child')).toHaveAttribute('data-capability', 'true')
    expect(mocks.getCapability).toHaveBeenCalledWith(expect.any(Request))
  })
})
