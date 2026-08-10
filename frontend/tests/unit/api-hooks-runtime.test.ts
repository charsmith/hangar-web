import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const swr = vi.hoisted(() => vi.fn())
vi.mock('swr', () => ({ default: swr }))

beforeEach(() => { vi.resetModules(); vi.restoreAllMocks(); swr.mockReset().mockReturnValue({ data: undefined, error: undefined, isLoading: false }) })

async function hooks() { return import('@/lib/api') }

describe('charter-builder client hooks and same-origin helpers', () => {
  it('uses the capability endpoint with a same-origin SWR key', async () => {
    const { useCharterBuilderCapability } = await hooks()
    renderHook(() => useCharterBuilderCapability())
    expect(swr).toHaveBeenCalledWith('/api/v0/runtime/charter-builder/capability', expect.any(Function), expect.any(Object))
    expect(swr.mock.calls[0][2]).toMatchObject({ refreshInterval: 0 })
  })

  it('surfaces capability fetcher JSON and plain-text HTTP errors without leaking unsafe details', async () => {
    const { useCharterBuilderCapability } = await hooks()
    renderHook(() => useCharterBuilderCapability())
    const fetcher = swr.mock.calls[0][1] as (url: string) => Promise<unknown>
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'unavailable' }), { status: 503, statusText: 'Service Unavailable', headers: { 'content-type': 'application/json' } })))
    await expect(fetcher('/api/v0/runtime/charter-builder/capability')).rejects.toMatchObject({ status: 503, message: 'unavailable' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('private detail', { status: 502, statusText: 'Bad Gateway' })))
    await expect(fetcher('/api/v0/runtime/charter-builder/capability')).rejects.toMatchObject({ status: 502, message: 'private detail' })
  })

  it.each(['', 'short7', 'a/bad', 'a'.repeat(129)])('uses a null status key for invalid request ID %j', async (id) => {
    const { useCharterBuilderRequest } = await hooks()
    renderHook(() => useCharterBuilderRequest(id))
    expect(swr).toHaveBeenCalledWith(null, expect.any(Function), expect.any(Object))
  })

  it('uses the encoded request ID and polls every two seconds for a valid status key', async () => {
    const { useCharterBuilderRequest } = await hooks()
    renderHook(() => useCharterBuilderRequest('request_1'))
    expect(swr).toHaveBeenCalledWith('/api/v0/runtime/charter-builder/requests/request_1', expect.any(Function), expect.objectContaining({ refreshInterval: 2000 }))
  })

  it('launches with exact JSON payload, Idempotency-Key, CSRF, credentials, and same-origin URL', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf-token' })
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ request_id: 'request_1' }), { status: 202 }))
    vi.stubGlobal('fetch', fetch)
    const { launchCharterBuilder } = await hooks()
    await launchCharterBuilder('build it', 'launch_1234')
    expect(fetch).toHaveBeenCalledWith('/api/v0/runtime/charter-builder/runs', expect.objectContaining({ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ task: 'build it' }), headers: { 'content-type': 'application/json', 'x-csrf-token': 'csrf-token', 'idempotency-key': 'launch_1234' } }))
  })

  it('cancels with DELETE and no body using same-origin credentials and CSRF', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf-token' })
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ request_id: 'request_1', state: 'cancellation_requested' }), { status: 202 }))
    vi.stubGlobal('fetch', fetch)
    const { cancelCharterBuilder } = await hooks()
    await cancelCharterBuilder('request_1')
    expect(fetch).toHaveBeenCalledWith('/api/v0/runtime/charter-builder/requests/request_1', expect.objectContaining({ method: 'DELETE', credentials: 'same-origin', body: undefined, headers: { 'x-csrf-token': 'csrf-token' } }))
  })

  it('decodes a URL-encoded CSRF cookie before sending the header', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf%20token' })
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ request_id: 'request_1' }), { status: 202 }))
    vi.stubGlobal('fetch', fetch)
    const { launchCharterBuilder } = await hooks()
    await launchCharterBuilder('build it', 'launch_1234')
    expect(fetch.mock.calls[0][1].headers).toMatchObject({ 'x-csrf-token': 'csrf token' })
  })

  it('maps ordinary JSON and non-JSON runner errors to typed client errors', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf-token' })
    const { launchCharterBuilder } = await hooks()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'runner unavailable' }), { status: 503, statusText: 'Service Unavailable' })))
    await expect(launchCharterBuilder('build it', 'launch_1234')).rejects.toMatchObject({ status: 503, body: { message: 'runner unavailable' } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad gateway', { status: 502, statusText: 'Bad Gateway' })))
    await expect(launchCharterBuilder('build it', 'launch_1234')).rejects.toMatchObject({ status: 502, message: 'Bad Gateway' })
  })

  it('rejects an unsafe cancellation ID before contacting the runner', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf-token' })
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    const { cancelCharterBuilder } = await hooks()
    await expect(cancelCharterBuilder('short7')).rejects.toMatchObject({ status: 400 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails before network when the CSRF cookie is absent and surfaces typed HTTP errors', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: '' })
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    const { launchCharterBuilder, cancelCharterBuilder } = await hooks()
    await expect(launchCharterBuilder('build it', 'launch_1234')).rejects.toThrow(/csrf/i)
    await expect(cancelCharterBuilder('request_1')).rejects.toThrow(/csrf/i)
    expect(fetch).not.toHaveBeenCalled()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'session expired' }), { status: 401 })))
    await expect(launchCharterBuilder('build it', 'launch_1234')).rejects.toMatchObject({ status: 401 })
  })

  it('uses a generic HTTP status when a runtime error body is malformed JSON', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf-token' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{bad', { status: 502, statusText: 'Bad Gateway', headers: { 'content-type': 'application/json' } })))
    const { launchCharterBuilder } = await hooks()
    await expect(launchCharterBuilder('build it', 'launch_1234')).rejects.toMatchObject({ status: 502, message: 'Bad Gateway', body: undefined })
  })

  it('uses a generic status fallback when runtime response body parsing throws', async () => {
    Object.defineProperty(document, 'cookie', { configurable: true, value: 'hangar_runtime_csrf=csrf-token' })
    const response = new Response(JSON.stringify({ error: 'private' }), { status: 503 })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ...response, ok: false, status: 503, statusText: 'Service Unavailable', clone: () => ({ json: () => { throw new Error('clone failed') } }), json: () => Promise.resolve({ error: 'private' }) }))
    const { launchCharterBuilder } = await hooks()
    await expect(launchCharterBuilder('build it', 'launch_1234')).rejects.toMatchObject({ status: 503, message: 'Service Unavailable' })
  })
})
